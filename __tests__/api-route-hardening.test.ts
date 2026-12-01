import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import completions from '../pages/api/providers/[providerId]/completions';
import models from '../pages/api/models';
import bedrockModels from '../pages/api/bedrock-models';
import { getProviderService, registerProviderService, type ModelSettings } from '../utils/providerService';
import { geminiModelPath } from '../utils/providers/google';
import { RATE_LIMIT_WINDOW_MS, resetRateLimits, takeRequest } from '../utils/rateLimit';

const origin = 'https://ai-dragrace.jonathanrreed.com';
const env = () => ({ ASSETS: { fetch: vi.fn(async () => new Response(null, { status: 404 })) } });
const raceBody = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ prompt: 'hello', model: 'synthetic-model', apiKey: 'synthetic-key', ...extra });
const post = (path: string, body: string, headers: Record<string, string> = { origin }) =>
  new Request(`${origin}${path}`, { method: 'POST', body, headers });
const events = async (response: Response) =>
  (await response.text()).split('\n\n').filter(Boolean).map((line) => JSON.parse(line.slice(6)));

beforeEach(() => resetRateLimits());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

describe('request limiter', () => {
  it('allows the limit, refuses the next request, and reopens after the window', () => {
    const start = 1_000_000;
    for (let i = 0; i < 3; i++) expect(takeRequest('a', 3, start + i)).toEqual({ allowed: true });
    expect(takeRequest('a', 3, start + 10_000)).toEqual({ allowed: false, retryAfterSeconds: 50 });
    expect(takeRequest('a', 3, start + RATE_LIMIT_WINDOW_MS - 1)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(takeRequest('a', 3, start + RATE_LIMIT_WINDOW_MS)).toEqual({ allowed: true });
  });

  it('counts each key on its own', () => {
    expect(takeRequest('a', 1, 0)).toEqual({ allowed: true });
    expect(takeRequest('a', 1, 1)).toMatchObject({ allowed: false });
    expect(takeRequest('b', 1, 1)).toEqual({ allowed: true });
  });

  it('keeps memory bounded when every key is still inside its window', () => {
    for (let i = 0; i < 25_000; i++) expect(takeRequest(`client-${i}`, 1, 5)).toEqual({ allowed: true });
    // The table was cleared on the way, so an early key starts a new window.
    expect(takeRequest('client-0', 1, 6)).toEqual({ allowed: true });
  });
});

describe('worker rate limit', () => {
  const from = (ip: string, path = '/api/bedrock-models') => post(path, '{}', { origin, 'cf-connecting-ip': ip });

  it('answers 429 with Retry-After once one client passes the route limit, and leaves other clients alone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    for (let i = 0; i < 60; i++) expect((await worker.fetch(from('203.0.113.7'), env())).status).toBe(200);

    const refused = await worker.fetch(from('203.0.113.7'), env());
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('60');
    expect(refused.headers.get('cache-control')).toBe('no-store');
    expect(refused.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await refused.json()).toEqual({ error: 'Too many requests. Try again in 60 seconds.' });

    expect((await worker.fetch(from('203.0.113.8'), env())).status).toBe(200);

    vi.setSystemTime(new Date('2026-11-30T12:01:00Z'));
    expect((await worker.fetch(from('203.0.113.7'), env())).status).toBe(200);
  });

  it('stops forwarding to the provider once the completions limit is reached', async () => {
    const upstream = vi.fn(async () => new Response('nope', { status: 401 }));
    vi.stubGlobal('fetch', upstream);
    const race = () => post('/api/providers/openai/completions', raceBody(), { origin, 'cf-connecting-ip': '203.0.113.9' });
    for (let i = 0; i < 120; i++) {
      const response = await worker.fetch(race(), env());
      expect(response.status).toBe(200);
      await response.text();
    }
    expect(upstream).toHaveBeenCalledTimes(120);
    expect((await worker.fetch(race(), env())).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(120);
  });

  it('does not count preflights or reads against the POST limit', async () => {
    for (let i = 0; i < 200; i++) {
      const preflight = new Request(`${origin}/api/bedrock-models`, { method: 'OPTIONS', headers: { origin, 'cf-connecting-ip': '203.0.113.10' } });
      expect((await worker.fetch(preflight, env())).status).toBe(204);
    }
    expect((await worker.fetch(from('203.0.113.10'), env())).status).toBe(200);
  });
});
