import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import completions from '../pages/api/providers/[providerId]/completions';
import models from '../pages/api/models';
import bedrockModels from '../pages/api/bedrock-models';
import { getProviderService, registerProviderService, type ModelSettings } from '../utils/providerService';
import { geminiModelPath } from '../utils/providers/google';
import fs from 'node:fs';
import path from 'node:path';

const origin = 'https://ai-dragrace.jonathanrreed.com';
const env = () => ({ ASSETS: { fetch: vi.fn(async () => new Response(null, { status: 404 })) } });
const raceBody = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ prompt: 'hello', model: 'synthetic-model', apiKey: 'synthetic-key', ...extra });
const post = (path: string, body: string, headers: Record<string, string> = { origin }) =>
  new Request(`${origin}${path}`, { method: 'POST', body, headers });
const events = async (response: Response) =>
  (await response.text()).split('\n\n').filter(Boolean).map((line) => JSON.parse(line.slice(6)));

afterEach(() => vi.unstubAllGlobals());

describe('Gemini model name in the request path', () => {
  it.each([
    '../../v1/files?x=',
    'models/../../v1beta/corpora',
    'models/..',
    'gemini-pro/../../cachedContents',
    'gemini-pro:generateContent?key=1#',
    'gemini-pro?alt=json',
    'gemini-pro#fragment',
    '%2e%2e%2fcachedContents',
    'tunedModels/x/permissions',
    'gemini..pro',
    '.hidden',
    'models/',
  ])('refuses %s before any request leaves the worker', async (model) => {
    const upstream = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', upstream);
    const google = getProviderService('google')!;
    await expect(google.generate('hello', model, 'synthetic-key').next()).rejects.toThrow('Invalid Gemini model name');
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ['gemini-4-neon', 'models/gemini-4-neon'],
    ['models/gemini-4-neon', 'models/gemini-4-neon'],
    ['gemini-2.5-flash-preview-09-2025', 'models/gemini-2.5-flash-preview-09-2025'],
    ['gemma_3n', 'models/gemma_3n'],
  ])('keeps the exact path for %s', async (model, path) => {
    expect(geminiModelPath(model)).toBe(path);
    const upstream = vi.fn(async (_url: string) => new Response('data: {}\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', upstream);
    const google = getProviderService('google')!;
    for await (const result of google.generate('hello', model, 'synthetic-key')) void result;
    expect(upstream).toHaveBeenCalledOnce();
    expect(upstream.mock.calls[0][0]).toBe(`https://generativelanguage.googleapis.com/v1beta/${path}:streamGenerateContent?alt=sse`);
  });

  it('reports a refused model through the stream instead of calling Google', async () => {
    const upstream = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', upstream);
    const response = await completions(post('/api/providers/google/completions', raceBody({ model: '../../v1/files?x=' })));
    const received = await events(response);
    expect(received.at(-1)).toEqual({ type: 'error', message: 'Invalid Gemini model name' });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('reasoningEffort setting', () => {
  const seen: (ModelSettings | undefined)[] = [];
  beforeEach(() => {
    seen.length = 0;
    registerProviderService({
      providerId: 'effort-probe',
      async getModels() { return []; },
      async *generate(_prompt, _model, _apiKey, _signal, settings) {
        seen.push(settings);
        yield { type: 'chunk', content: 'ok' };
      },
    });
  });

  it.each([
    ['an object whose toString is not callable', { toString: 1 }],
    ['an object whose toString and valueOf are not callable', { toString: null, valueOf: null }],
    ['an array holding a valid value', ['high']],
    ['a nested array', [['low']]],
    ['a number', 1],
    ['a boolean', true],
    ['null', null],
    ['an unknown string', 'maximum'],
  ])('ignores %s without throwing', async (_name, reasoningEffort) => {
    const response = await completions(post('/api/providers/effort-probe/completions', raceBody({ settings: { reasoningEffort } })));
    expect(response.status).toBe(200);
    expect((await events(response)).at(-1)).toEqual({ type: 'chunk', content: 'ok' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.reasoningEffort).toBeUndefined();
  });

  it.each(['low', 'medium', 'high'] as const)('passes %s through', async (reasoningEffort) => {
    const response = await completions(post('/api/providers/effort-probe/completions', raceBody({ settings: { reasoningEffort } })));
    await response.text();
    expect(seen[0]?.reasoningEffort).toBe(reasoningEffort);
  });
});

describe('POST without an Origin header', () => {
  const routes = [
    ['/api/providers/openai/completions', completions, raceBody()],
    ['/api/models', models, JSON.stringify({ providerId: 'zhipu', apiKey: 'synthetic-key' })],
    ['/api/bedrock-models', bedrockModels, '{}'],
  ] as const;

  it.each(routes)('is refused by %s before any provider call', async (path, handler, body) => {
    const upstream = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', upstream);
    const response = await handler(post(path, body, {}));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: 'Origin not allowed' });
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.has('access-control-allow-origin')).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(routes)('still serves %s to the site itself', async (path, handler, body) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"data":[]}')));
    const response = await handler(post(path, body));
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    await response.text();
  });

  it.each(routes)('keeps a header-less GET on %s a plain 405', async (path, handler) => {
    const response = await handler(new Request(`${origin}${path}`, { method: 'GET' }));
    expect(response.status).toBe(405);
  });
});

describe('Origin values that only parse to the site origin', () => {
  it.each([
    `${origin}/extra`,
    'https://user:pass@ai-dragrace.jonathanrreed.com',
    `blob:${origin}/6f1c0f5e-0000-4000-8000-000000000000`,
    `${origin}/`,
    'null',
  ])('refuses %s and never echoes it back', async (value) => {
    const upstream = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', upstream);
    const response = await completions(post('/api/providers/openai/completions', raceBody(), { origin: value }));
    expect(response.status).toBe(403);
    expect(response.headers.has('access-control-allow-origin')).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('POST without an Origin header, through the worker', () => {
  it.each(['/api/providers/openai/completions', '/api/models', '/api/bedrock-models'])('gets a 403 from %s with the security headers', async (route) => {
    const upstream = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', upstream);
    const response = await worker.fetch(post(route, raceBody(), {}), env());
    expect(response.status).toBe(403);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(await response.json()).toMatchObject({ error: 'Origin not allowed' });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('provider requests never follow a redirect', () => {
  // The key travels in a header. A redirect would hand that header, and the
  // prompt on a 307 or 308, to whatever host the redirect names. The mode is
  // 'manual' because Cloudflare's runtime rejects 'error' outright: with it,
  // fetch throws before any request is made and every race fails.
  const sources = [
    ...fs.readdirSync(path.join(__dirname, '../utils/providers')).filter((file) => file.endsWith('.ts') && file !== 'bedrock.ts').map((file) => `utils/providers/${file}`),
    'pages/api/models.ts',
  ];

  it.each(sources)('every fetch in %s sets redirect: manual', (file) => {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const calls = source.split('await fetch(').slice(1);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.slice(0, call.indexOf('\n', call.indexOf('\n') + 1))).toContain("redirect: 'manual',");
  });

  it.each(['openai', 'groq', 'anthropic', 'google', 'cohere', 'mistral', 'together', 'fireworks', 'openrouter', 'cerebras', 'moonshot', 'zhipu'])('%s sends its completion request with redirect: manual over https', async (providerId) => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response('nope', { status: 401 }));
    vi.stubGlobal('fetch', upstream);
    const response = await completions(post(`/api/providers/${providerId}/completions`, raceBody()));
    await response.text();
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0];
    expect(init?.redirect).toBe('manual');
    expect(new URL(url).protocol).toBe('https:');
  });

  it.each(['anthropic', 'moonshot', 'groq', 'google', 'openai', 'fireworks', 'openrouter', 'together', 'mistral', 'cohere', 'perplexity', 'xai', 'deepseek', 'ai21'])('%s sends its model-list request with redirect: manual', async (providerId) => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"data":[]}'));
    vi.stubGlobal('fetch', upstream);
    const response = await models(post('/api/models', JSON.stringify({ providerId, apiKey: 'synthetic-key' })));
    expect(response.status).toBe(200);
    expect(upstream).toHaveBeenCalledOnce();
    expect(upstream.mock.calls[0][1]?.redirect).toBe('manual');
  });

  // With 'manual' the runtime hands back the 3xx itself. Every provider call
  // already refuses a response that is not ok, so the redirect ends the lane.
  it.each(['openai', 'groq', 'anthropic', 'google', 'cohere', 'mistral', 'together', 'fireworks', 'openrouter', 'cerebras', 'moonshot', 'zhipu'])('%s reports a provider redirect as an error after exactly one request', async (providerId) => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 307, headers: { location: 'https://elsewhere.example/v1' } }));
    vi.stubGlobal('fetch', upstream);
    const response = await completions(post(`/api/providers/${providerId}/completions`, raceBody()));
    const received = await events(response);
    expect(upstream).toHaveBeenCalledOnce();
    expect(received.at(-1)?.type).toBe('error');
    expect(received.at(-1)?.message).toContain('307');
    expect(received.some((event: { type: string }) => event.type === 'chunk' || event.type === 'metrics')).toBe(false);
  });

  it.each(['anthropic', 'moonshot', 'groq', 'openrouter', 'google'])('%s falls back instead of following a redirect from its model-list endpoint', async (providerId) => {
    // A parseable body in both shapes the route reads, so only the status
    // check stands between this response and the model list.
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response(
      '{"data":[{"id":"from-a-redirect"}],"models":[{"name":"models/from-a-redirect","supportedGenerationMethods":["generateContent"]}]}',
      { status: 302, headers: { location: 'https://elsewhere.example/v1/models' } },
    ));
    vi.stubGlobal('fetch', upstream);
    const response = await models(post('/api/models', JSON.stringify({ providerId, apiKey: 'synthetic-key' })));
    expect(upstream).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect((await response.json()).data).not.toContain('from-a-redirect');
  });
});
