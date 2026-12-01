import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import models from '../pages/api/models';
import bedrockModels from '../pages/api/bedrock-models';
import { getProviderService } from '../utils/providerService';
import '../utils/providers/google';
import '../utils/providers/anthropic';
import '../utils/providers/moonshot';
import '../utils/providers/zhipu';
import {
  fetchGoogleModels,
  fetchMoonshotModels,
  fetchOpenAIModels,
  fetchZhipuModels,
  fetchGroqModels,
  fetchAnthropicModels,
  fetchOpenRouterModels,
  fetchFireworksModels,
  fetchCohereModels,
  fetchMistralModels,
  fetchBedrockModels,
  fetchPerplexityModels,
  fetchXaiModels,
  fetchDeepSeekModels,
  fetchAI21Models,
  fetchCerebrasModels,
} from '../utils/fetchModels';

const origin = 'https://ai-dragrace.jonathanrreed.com';
const list = (providerId: string) => models(new Request(`${origin}/api/models`, {
  method: 'POST',
  headers: { origin },
  body: JSON.stringify({ providerId, apiKey: 'synthetic-key' }),
}));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const GEMINI_LIST = 'https://generativelanguage.googleapis.com/v1beta/models';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a live model listing is shown as it is', () => {
  it.each(['anthropic', 'moonshot', 'groq', 'openai', 'fireworks', 'openrouter', 'together', 'mistral', 'cohere', 'perplexity', 'xai', 'deepseek', 'ai21'])('%s returns only the models the provider listed', async (providerId) => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: [{ id: 'live-model-a' }, { id: 'live-model-b' }] })));
    const response = await list(providerId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: ['live-model-a', 'live-model-b'] });
  });

  it.each([
    ['openai', fetchOpenAIModels, 'gpt-listed'],
    ['moonshot', fetchMoonshotModels, 'kimi-live'],
    ['zhipu', fetchZhipuModels, 'glm-live'],
  ] as const)('the %s picker adds nothing to the proxy list', async (_providerId, fetcher, id) => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: [id] })));
    expect(await fetcher('synthetic-key')).toEqual([id]);
  });
});

describe('the OpenAI picker filter', () => {
  it('keeps the models OpenAI documents for Chat Completions with text out, and unknown families', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: [
      'chat-latest', 'gpt-6.2-sol', 'gpt-4.1-mini', 'o3', 'gpt-audio-1.5', 'some-new-family-1',
      // A fine-tune is judged by its base model, not by words in its custom suffix.
      'ft:gpt-4.1-mini-2025-04-14:acme:image-reasoning:7p4lURel',
      'gpt-image-2.6-flare', 'gpt-realtime-2.1', 'gpt-live-1', 'gpt-transcribe', 'gpt-realtime-whisper',
      'text-embedding-3-large', 'omni-moderation-latest',
      // Speech API only, and Responses API only.
      'gpt-4o-mini-tts', 'gpt-5.5-pro', 'o3-pro', 'gpt-5.5-pro-2026-04-23', 'gpt-5.3-codex', 'o3-deep-research', 'gpt-oss-120b', 'gpt-5.6-cyber',
      // Listed as ResponsesOnlyModel in the Responses API reference.
      'gpt-6-cyber', 'gpt-6.2-sol-healthcare', 'gpt-6.2-astra-healthcare', 'gpt-6.2-astra-law', 'gpt-rosalind-research', 'gpt-6-rosalind',
      'ft:gpt-5.3-codex:acme:plain:7p4lURel',
    ] })));
    expect(await fetchOpenAIModels('synthetic-key')).toEqual([
      'chat-latest', 'gpt-6.2-sol', 'gpt-4.1-mini', 'o3', 'gpt-audio-1.5', 'some-new-family-1',
      'ft:gpt-4.1-mini-2025-04-14:acme:image-reasoning:7p4lURel',
    ]);
  });

  it('falls back to the static list when nothing in the live list can race', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: ['text-embedding-3-large', 'whisper-1'] })));
    const ids = await fetchOpenAIModels('synthetic-key');
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every(id => id.startsWith('gpt-'))).toBe(true);
  });
});

describe('the Moonshot service', () => {
  it('returns the live list without merging a legacy one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: [{ id: 'kimi-live' }] })));
    expect(await getProviderService('moonshot')!.getModels('synthetic-key')).toEqual(['kimi-live']);
  });
});

describe('Gemini model listing', () => {
  const page = (models: unknown[], nextPageToken?: string) => json(nextPageToken ? { models, nextPageToken } : { models });

  it('lists the models that can generate text, with the key in a header and redirects not followed', async () => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => page([
      { name: 'models/gemini-listed-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
      { name: 'models/gemini-listed-stream', supportedGenerationMethods: ['streamGenerateContent'] },
      // These answer generateContent with audio, images or video, which a lane cannot show.
      { name: 'models/gemini-3.8-flash-tts', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-nano-banana-2.1', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-native-audio-preview-12-2025', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-live', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-omni-1.2-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-live', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/no-methods' },
      { name: 'tunedModels/x/permissions', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/../cachedContents', supportedGenerationMethods: ['generateContent'] },
      { name: 42, supportedGenerationMethods: ['generateContent'] },
      null,
    ]));
    vi.stubGlobal('fetch', upstream);
    const response = await list('google');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: ['gemini-listed-flash', 'gemini-listed-stream'] });
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0];
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(GEMINI_LIST);
    expect(url).not.toContain('synthetic-key');
    expect(parsed.searchParams.has('key')).toBe(false);
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('synthetic-key');
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('follows nextPageToken and stops at the page cap', async () => {
    let n = 0;
    const upstream = vi.fn(async (_url: string) => {
      n += 1;
      return page([{ name: `models/gemini-page-${n}`, supportedGenerationMethods: ['generateContent'] }], `token-${n}`);
    });
    vi.stubGlobal('fetch', upstream);
    const body = await (await list('google')).json();
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(new URL(upstream.mock.calls[1][0]).searchParams.get('pageToken')).toBe('token-1');
    expect(new URL(upstream.mock.calls[2][0]).searchParams.get('pageToken')).toBe('token-2');
    expect(body.data).toEqual(['gemini-page-1', 'gemini-page-2', 'gemini-page-3']);
  });

  it('falls back to the static list when no listed ID survives validation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => page([
      { name: `models/gemini-${'x'.repeat(600)}`, supportedGenerationMethods: ['generateContent'] },
    ])));
    const body = await (await list('google')).json();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((id: string) => id.startsWith('gemini-') && id.length < 100)).toBe(true);
  });

  it('falls back when a page is larger than the byte cap, without parsing it', async () => {
    const huge = JSON.stringify({ models: [{ name: 'models/gemini-huge', supportedGenerationMethods: ['generateContent'], description: 'x'.repeat(3_000_000) }] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(huge, { status: 200 })));
    const parse = vi.spyOn(JSON, 'parse');
    const body = await (await list('google')).json();
    expect(body.data).not.toContain('gemini-huge');
    expect(body.data.length).toBeGreaterThan(0);
    expect(parse.mock.calls.some(([text]) => typeof text === 'string' && text.length > 2_000_000)).toBe(false);
  });

  it('aborts the upstream request before falling back from an oversized page', async () => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200, headers: { 'content-length': '3000000' } }));
    vi.stubGlobal('fetch', upstream);
    const body = await (await list('google')).json();
    expect(body.data.length).toBeGreaterThan(0);
    expect(upstream.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('stops paging when the page token is implausibly long', async () => {
    const upstream = vi.fn(async (_url: string) => page([{ name: 'models/gemini-one', supportedGenerationMethods: ['generateContent'] }], 't'.repeat(5000)));
    vi.stubGlobal('fetch', upstream);
    const body = await (await list('google')).json();
    expect(upstream).toHaveBeenCalledOnce();
    expect(body.data).toEqual(['gemini-one']);
  });

  it('falls back to the static list when Google refuses the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 400 } }, 400)));
    const body = await (await list('google')).json();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((id: string) => id.startsWith('gemini-'))).toBe(true);
  });

  it('gives the picker the live Gemini list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: ['gemini-live-flash'] })));
    expect(await fetchGoogleModels('synthetic-key')).toEqual(['gemini-live-flash']);
  });
});

describe('static model lists', () => {
  // IDs that are retired, renamed, or were never released. None of them may
  // reach a picker from a fallback path.
  const STALE = [
    'gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-4', 'gpt-3.5-turbo', 'o1', 'o1-mini', 'o1-preview', 'o3-high', 'gpt-5-preview',
    'claude-3-opus-20240229', 'claude-3-sonnet-20240229', 'claude-3-7-sonnet-20250224', 'claude-opus-4-20250522',
    'llama3-70b-8192', 'llama3-8b-8192', 'llama-3.1-70b-versatile', 'mixtral-8x7b-32768', 'gemma2-9b-it',
    'gemini-1.5-flash-latest', 'gemini-1.5-pro-latest', 'gemini-1.0-pro', 'gemini-1.5-pro', 'gemini-2.0-flash-exp',
    'grok-2-latest', 'jamba-1.5-mini', 'sonar-reasoning', 'command-r-plus', 'open-mixtral-8x7b', 'llama3.1-8b',
    'amazon.titan-text-lite-v1', 'anthropic.claude-3-opus-20240229-v1:0', 'ai21.j2-mid-v1', 'glm-4-plus', 'moonshot-v1-8k',
    // Earlier OpenRouter, Fireworks, Bedrock, DeepSeek, Moonshot and Z.AI fallbacks.
    'openai/gpt-4o', 'openai/gpt-4-turbo', 'anthropic/claude-3.5-sonnet', 'google/gemini-pro-1.5', 'meta-llama/llama-3.1-70b-instruct',
    'accounts/fireworks/models/llama-v3p1-70b-instruct', 'accounts/fireworks/models/llama-v3p1-8b-instruct', 'accounts/fireworks/models/mixtral-8x7b-instruct',
    'anthropic.claude-3-sonnet-20240229-v1:0', 'anthropic.claude-3-haiku-20240307-v1:0', 'amazon.titan-text-express-v1', 'meta.llama3-70b-instruct-v1:0',
    'deepseek-chat', 'deepseek-reasoner',
    'kimi-k2-0905-preview', 'kimi-k2-thinking', 'kimi-k2-turbo-preview', 'kimi-latest', 'glm-4.6-thinking', 'glm-4-air',
    // Listed by the vendor, but not for every account: enterprise-only, or existing users only.
    'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemini-2.5-flash-lite', 'kimi-k2.7-code', 'kimi-k2.7-code-highspeed', 'kimi-k2.6',
  ];
  const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));

  it.each(['anthropic', 'moonshot', 'groq', 'zhipu', 'google', 'openai', 'fireworks', 'openrouter', 'mistral', 'cohere', 'perplexity', 'xai', 'deepseek', 'ai21'])('the %s server fallback offers no stale ID', async (providerId) => {
    offline();
    const body = await (await list(providerId)).json();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.filter((id: string) => STALE.includes(id))).toEqual([]);
  });

  it.each([
    fetchOpenAIModels, fetchGroqModels, fetchAnthropicModels, fetchGoogleModels, fetchOpenRouterModels, fetchFireworksModels,
    fetchCohereModels, fetchMistralModels, fetchBedrockModels, fetchMoonshotModels, fetchZhipuModels, fetchPerplexityModels,
    fetchXaiModels, fetchDeepSeekModels, fetchAI21Models, fetchCerebrasModels,
  ])('the picker fallback %# offers no stale ID', async (fetcher) => {
    offline();
    const ids = await fetcher('synthetic-key');
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter(id => STALE.includes(id))).toEqual([]);
  });

  it('the provider services and the Bedrock route offer no stale ID', async () => {
    offline();
    const services = await Promise.all(['google', 'anthropic', 'moonshot', 'zhipu'].map(id => getProviderService(id)!.getModels('synthetic-key')));
    const bedrock = (await (await bedrockModels(new Request(`${origin}/api/bedrock-models`, { method: 'POST', headers: { origin }, body: '{}' }))).json()).models;
    for (const ids of [...services, bedrock]) {
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.filter((id: string) => STALE.includes(id))).toEqual([]);
    }
  });
});
