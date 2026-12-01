export const config = { runtime: 'edge' };

import { corsHeadersForRequest, readJsonBodyWithLimit, redactCredentials, sanitizeApiKey, sanitizeModelIds } from '../../utils/requestSecurity';
import { staticModels } from '../../utils/staticModels';
import { geminiModelPath } from '../../utils/providers/google';

type ModelResponse = {
    data: string[];
    error?: string;
};

const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
// Google returns up to 1000 models a page at this size, so a second page is
// unlikely. The cap keeps a looping page token from holding the route open.
const GEMINI_MAX_PAGES = 3;
const GEMINI_TEXT_METHODS = ['generateContent', 'streamGenerateContent'];
// A page of about 100 models is roughly 100 KB today. 2 MB leaves room for a
// full 1000-model page without letting a broken upstream fill the worker's memory.
const GEMINI_MAX_PAGE_BYTES = 2_000_000;
// Page tokens are opaque but short. A longer one is not worth another request.
const GEMINI_MAX_PAGE_TOKEN_LENGTH = 1024;
// The models resource has no output modality field
// (https://ai.google.dev/api/models#Resource:Model), so models whose generateContent
// answers in audio, images or video are known by the names Google gives them in
// https://ai.google.dev/gemini-api/docs/models: *-tts, *-image, *-live, *-native-audio,
// *-transcribe, *-live-translate, Nano Banana, Gemini Omni, Genie, Imagen, Lyria and Veo.
// A race lane reads text parts only.
const GEMINI_NON_TEXT_MODEL = /(?:^|-)(?:tts|image|live|native-audio|transcribe|translate)(?:-|$)|^(?:gemini-nano-banana|gemini-omni|genie|imagen|lyria|veo)(?:-|$)/;

// Gemini answers with { models: [{ name: 'models/x', supportedGenerationMethods }], nextPageToken }.
// Keep the models a race can call, as bare IDs the completion route accepts.
function geminiTextModelIds(payload: unknown): string[] {
    const models = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).models : undefined;
    if (!Array.isArray(models)) return [];
    const ids: string[] = [];
    for (const model of models) {
        if (!model || typeof model !== 'object') continue;
        const { name, supportedGenerationMethods: methods } = model as Record<string, unknown>;
        if (typeof name !== 'string' || !Array.isArray(methods)) continue;
        if (!methods.some((method) => GEMINI_TEXT_METHODS.includes(method))) continue;
        if (!name.startsWith('models/')) continue;
        try {
            const id = geminiModelPath(name).slice('models/'.length);
            if (!GEMINI_NON_TEXT_MODEL.test(id)) ids.push(id);
        } catch {
            // Not a name the completion route would send to Google.
        }
    }
    return ids;
}

async function listGeminiModels(apiKey: string, signal: AbortSignal): Promise<string[]> {
    const ids: string[] = [];
    let pageToken = '';
    for (let page = 0; page < GEMINI_MAX_PAGES; page++) {
        const url = new URL(GEMINI_MODELS_URL);
        url.searchParams.set('pageSize', '1000');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        const response = await fetch(url.toString(), {
            redirect: 'manual',
            headers: { 'x-goog-api-key': apiKey },
            signal,
        });
        if (!response.ok) {
            throw new Error(`Google error: ${response.status}`);
        }
        const parsed = await readJsonBodyWithLimit(response, GEMINI_MAX_PAGE_BYTES);
        if (!parsed.ok) throw new Error(`Google model page unreadable: ${parsed.error}`);
        const data = parsed.value;
        ids.push(...geminiTextModelIds(data));
        const next = data && typeof data === 'object' ? (data as Record<string, unknown>).nextPageToken : undefined;
        if (typeof next !== 'string' || !next || next.length > GEMINI_MAX_PAGE_TOKEN_LENGTH) break;
        pageToken = next;
    }
    // Validate here, so a page of unusable IDs falls back instead of returning [].
    return sanitizeModelIds(ids);
}

function jsonResponse(data: ModelResponse, corsHeaders: Record<string, string>, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
}

function extractModelIds(payload: unknown): string[] {
    let items: unknown[] = [];
    let preferName = false;
    if (Array.isArray(payload)) {
        items = payload;
    } else if (payload && typeof payload === 'object') {
        const record = payload as Record<string, unknown>;
        if (Array.isArray(record.data)) items = record.data;
        else if (Array.isArray(record.models)) {
            items = record.models;
            preferName = true;
        }
    }
    return sanitizeModelIds(items.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined;
        const model = item as Record<string, unknown>;
        return preferName ? (model.name || model.id) : model.id;
    }));
}

export default async function handler(req: Request): Promise<Response> {
    const corsHeaders = corsHeadersForRequest(req);
    if (!corsHeaders) {
        return new Response(JSON.stringify({ data: [], error: 'Origin not allowed' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' },
        });
    }
    if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (req.method !== 'POST') {
        return jsonResponse({ data: [], error: 'Method not allowed' }, corsHeaders, 405);
    }

    const parsedBody = await readJsonBodyWithLimit(req, 16_384);
    if (!parsedBody.ok) return jsonResponse({ data: [], error: parsedBody.error }, corsHeaders, parsedBody.status);
    if (!parsedBody.value || typeof parsedBody.value !== 'object') {
        return jsonResponse({ data: [], error: 'Request body must be an object' }, corsHeaders, 400);
    }

    const { providerId, apiKey: rawApiKey } = parsedBody.value as Record<string, unknown>;
    if (typeof providerId !== 'string' || !providerId || providerId.length > 80) {
        return jsonResponse({ data: [], error: 'Valid provider ID required' }, corsHeaders, 400);
    }
    if (typeof rawApiKey !== 'string' || rawApiKey.length > 4096) {
        return jsonResponse({ data: [], error: 'Valid API key required' }, corsHeaders, 400);
    }
    const apiKey = sanitizeApiKey(rawApiKey);

    if (!apiKey) {
        return jsonResponse({ data: [], error: 'API key required' }, corsHeaders, 400);
    }


    try {
        let ids: string[] = [];
        const timeout = 8000; // 8 second timeout

        if (providerId === 'anthropic') {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            try {
                const response = await fetch('https://api.anthropic.com/v1/models', {
                    redirect: 'manual',
                    headers: {
                        'x-api-key': apiKey,
                        'anthropic-version': '2023-06-01',
                    },
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);
                if (!response.ok) {
                    throw new Error(`Anthropic error: ${response.status}`);
                }
                const data = await response.json();
                ids = extractModelIds(data);
                if (!ids.length) throw new Error('Empty model list');
            } catch (e) {
                clearTimeout(timeoutId);
                console.warn(`[Proxy] Anthropic fetch failed, using fallback`);
                ids = staticModels('anthropic');
            }
        }

        else if (providerId === 'moonshot') {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            try {
                const response = await fetch('https://api.moonshot.ai/v1/models', {
                    redirect: 'manual',
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);
                if (!response.ok) {
                    throw new Error(`Moonshot error: ${response.status}`);
                }
                const data = await response.json();
                ids = extractModelIds(data);
                if (!ids.length) throw new Error('Empty model list');
            } catch (e) {
                clearTimeout(timeoutId);
                console.warn(`[Proxy] Moonshot fetch failed, using fallback`);
                ids = staticModels('moonshot');
            }
        }

        else if (providerId === 'google') {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            try {
                ids = await listGeminiModels(apiKey, controller.signal);
                clearTimeout(timeoutId);
                if (!ids.length) throw new Error('Empty model list');
            } catch (e) {
                clearTimeout(timeoutId);
                // A page rejected by its declared size was never read; aborting closes its body.
                controller.abort();
                console.warn(`[Proxy] Google fetch failed, using fallback`);
                ids = staticModels('google');
            }
        }

        else if (providerId === 'zhipu') {
            // Zhipu doesn't have a simple list endpoint - use static list
            ids = staticModels('zhipu');
        }

        else if (providerId === 'groq') {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            try {
                const response = await fetch('https://api.groq.com/openai/v1/models', {
                    redirect: 'manual',
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);
                if (!response.ok) {
                    throw new Error(`Groq error: ${response.status}`);
                }
                const data = await response.json();
                ids = extractModelIds(data);
                if (!ids.length) throw new Error('Empty model list');
            } catch (e) {
                clearTimeout(timeoutId);
                console.warn(`[Proxy] Groq fetch failed, using fallback`);
                ids = staticModels('groq');
            }
        }

        else if (['openai', 'fireworks', 'openrouter', 'together', 'mistral', 'cohere', 'perplexity', 'xai', 'deepseek', 'ai21'].includes(providerId)) {
            // Standard OpenAI-compatible listing
            const urls: Record<string, string> = {
                openai: 'https://api.openai.com/v1/models',
                fireworks: 'https://api.fireworks.ai/inference/v1/models',
                openrouter: 'https://openrouter.ai/api/v1/models',
                together: 'https://api.together.xyz/v1/models',
                mistral: 'https://api.mistral.ai/v1/models',
                cohere: 'https://api.cohere.com/v1/models',
                perplexity: 'https://api.perplexity.ai/models',
                xai: 'https://api.x.ai/v1/models',
                deepseek: 'https://api.deepseek.com/models',
                ai21: 'https://api.ai21.com/studio/v1/models',
            };

            const url = urls[providerId];
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);

            try {
                const response = await fetch(url, {
                    redirect: 'manual',
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);

                if (!response.ok) {
                    throw new Error(`${providerId} error: ${response.status}`);
                }
                const data = await response.json();

                ids = extractModelIds(data);
                if (!ids.length) throw new Error('Empty model list');
            } catch (e) {
                clearTimeout(timeoutId);
                console.warn(`[Proxy] ${providerId} fetch failed, using fallback if available`);
                ids = staticModels(providerId);
            }
        }

        return jsonResponse({ data: sanitizeModelIds(ids) }, corsHeaders);

    } catch (error) {
        // Upstream messages can include request metadata beyond recognizable keys.
        console.error(`[Proxy Error] Provider: ${redactCredentials(providerId, [rawApiKey, apiKey])}`);

        // Return fallback data instead of error when possible
        const fallback = staticModels(providerId);
        if (fallback.length > 0) {
            return jsonResponse({ data: sanitizeModelIds(fallback) }, corsHeaders);
        }

        const safeMessage = redactCredentials(error, [rawApiKey, apiKey]);
        return jsonResponse({
            data: [],
            error: safeMessage.includes('401') || safeMessage.includes('403')
                ? 'Invalid API Key'
                : 'Failed to fetch models'
        }, corsHeaders, 500);
    }
}
