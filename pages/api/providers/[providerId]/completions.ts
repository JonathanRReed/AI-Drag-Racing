// pages/api/providers/[providerId]/completions.ts

export const config = { runtime: 'edge' };

import { getProviderService, type ModelSettings } from '../../../../utils/providerService';
import {
  boundedNumber,
  corsHeadersForRequest,
  readJsonBodyWithLimit,
  redactCredentials,
  validateRaceRequestBody,
} from '../../../../utils/requestSecurity';
// Side-effect imports to register provider services (exclude Bedrock for Edge)
import '../../../../utils/providers/openai';
import '../../../../utils/providers/groq';
import '../../../../utils/providers/anthropic';
import '../../../../utils/providers/google';
import '../../../../utils/providers/cohere';
import '../../../../utils/providers/mistral';
import '../../../../utils/providers/together';
import '../../../../utils/providers/fireworks';
import '../../../../utils/providers/openrouter';
import '../../../../utils/providers/cerebras';
import '../../../../utils/providers/moonshot';
import '../../../../utils/providers/zhipu';

export default async function handler(req: Request): Promise<Response> {
  const corsHeaders = corsHeadersForRequest(req);
  if (!corsHeaders) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' },
    });
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const url = new URL(req.url);
  const match = url.pathname.match(/\/api\/providers\/([^/]+)\/completions/);
  const providerId = match?.[1];

  if (!providerId) {
    return new Response(JSON.stringify({ error: 'Invalid provider ID' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const parsedBody = await readJsonBodyWithLimit(req, 131_072);
  if (!parsedBody.ok) {
    return new Response(JSON.stringify({ error: parsedBody.error }), {
      status: parsedBody.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const validation = validateRaceRequestBody(parsedBody.value);
  if (!validation.ok) {
    return new Response(JSON.stringify({ error: validation.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  const { prompt, model, apiKey, settings } = validation.value;

  // Compare the value itself. String() throws on a JSON object such as
  // {"toString": 1}, and turns ["high"] into a match that is not a string.
  const effort = settings.reasoningEffort;

  // Extract model settings with defaults
  const modelSettings: ModelSettings = {
    temperature: boundedNumber(settings.temperature, 0.7, 0, 2),
    maxTokens: Math.round(boundedNumber(settings.maxTokens, 2048, 1, 32768)),
    topP: boundedNumber(settings.topP, 1, 0, 1),
    reasoningEffort: effort === 'low' || effort === 'medium' || effort === 'high' ? effort : undefined,
  };

  const providerService = getProviderService(providerId);

  if (!providerService) {
    return new Response(JSON.stringify({ error: `Provider '${providerId}' not found` }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  let streamController!: TransformStreamDefaultController<Uint8Array>;
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
    start(controller) { streamController = controller; },
  });
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const requestSignal = req.signal;
  const providerController = new AbortController();
  const signal = providerController.signal;
  let aborted = false;
  const cleanup = () => requestSignal?.removeEventListener('abort', stop);
  const stop = () => {
    if (aborted) return;
    aborted = true;
    cleanup();
    providerController.abort();
    // writer.abort() alone can wait behind a backpressured write. Error both
    // stream sides immediately so Request abort cannot strand that write.
    streamController.error(new DOMException('Completion stream cancelled', 'AbortError'));
  };
  if (requestSignal?.aborted) stop();
  else requestSignal?.addEventListener('abort', stop, { once: true });
  // Reader cancellation rejects writer.closed even while the provider is
  // waiting for its next chunk. Do not wait for another write to notice it.
  void writer.closed.catch(stop);

  const writeEvent = async (data: any) => {
    if (aborted) return;
    const chunk = `data: ${JSON.stringify(data)}\n\n`;
    try {
      await writer.write(encoder.encode(chunk));
    } catch {
      stop();
    }
  };

  (async () => {
    try {
      if (aborted) return;
      const edgeRegion = (req as Request & { cf?: { colo?: string } }).cf?.colo ?? null;
      await writeEvent({
        type: 'meta',
        data: { edgeRegion, requestStartedAt: new Date().toISOString() },
      });
      if (aborted) return;
      const generator = providerService.generate(prompt, model, apiKey, signal, modelSettings);
      for await (const result of generator) {
        if (aborted) break;
        if (result.type === 'metrics') {
          await writeEvent({
            ...result,
            data: {
              ...result.data,
              tokenCountSource: result.data.tokenCountSource ?? 'estimated',
              timingSource: result.data.timingSource ?? 'edge-measured',
            },
          });
        } else if (result.type === 'error') {
          await writeEvent({ type: 'error', message: redactCredentials(result.message, apiKey) });
        } else {
          await writeEvent(result);
        }
        // A pending write may have rejected on cancellation. Close this
        // iterator now instead of requesting one more provider result.
        if (aborted) break;
      }
    } catch (error) {
      // Emit error to client unless already aborted
      if (!aborted) {
        const message = redactCredentials(error, apiKey);
        try { await writeEvent({ type: 'error', message }); } catch {}
      }
    } finally {
      cleanup();
      try { await writer.close(); } catch {}
      try { writer.releaseLock(); } catch {}
    }
  })();

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders,
    },
  });
}
