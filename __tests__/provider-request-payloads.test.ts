import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProviderService, type ModelSettings } from '../utils/providerService';
import '../utils/providers/openai';
import '../utils/providers/anthropic';
import '../utils/providers/google';
import '../utils/providers/groq';
import '../utils/providers/cerebras';
import '../utils/providers/fireworks';
import '../utils/providers/together';
import '../utils/providers/openrouter';
import '../utils/providers/cohere';
import '../utils/providers/mistral';
import '../utils/providers/moonshot';
import '../utils/providers/zhipu';

// The settings a new visitor races with (pages/index.tsx).
const DEFAULTS: ModelSettings = { temperature: 0.7, maxTokens: 2048, topP: 1 };
const PROMPT = 'hello';
const messages = [{ role: 'user', content: PROMPT }];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Runs one race lane against a stubbed fetch and returns the JSON body it sent. */
async function sentBody(providerId: string, model: string, settings: ModelSettings = DEFAULTS) {
  const upstream = vi.fn(async (_url: string, _init?: RequestInit) => new Response('', { status: 200 }));
  vi.stubGlobal('fetch', upstream);
  const service = getProviderService(providerId);
  if (!service) throw new Error(`No service for ${providerId}`);
  for await (const _ of service.generate(PROMPT, model, 'synthetic-key', undefined, settings)) {
    // Drain the stream so the request is sent.
  }
  expect(upstream).toHaveBeenCalledOnce();
  const [url, init] = upstream.mock.calls[0];
  return { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
}

describe('OpenAI sends only fields the model accepts', () => {
  const reasoningDefault = (model: string) => ({ model, messages, stream: true, max_completion_tokens: 2048 });

  it.each(['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'])('%s gets no sampling fields and max_completion_tokens', async (model) => {
    expect((await sentBody('openai', model)).body).toEqual(reasoningDefault(model));
  });

  it.each(['gpt-5.5', 'gpt-5.2', 'o3', 'o4-mini', 'gpt-7-nova', 'chat-latest', 'some-future-model'])('%s, a reasoning or unknown family, gets no sampling fields', async (model) => {
    expect((await sentBody('openai', model)).body).toEqual(reasoningDefault(model));
  });

  it.each(['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini'])('%s, a non-reasoning model, keeps the user sampling values', async (model) => {
    expect((await sentBody('openai', model, { temperature: 0.2, topP: 0.9, maxTokens: 512 })).body).toEqual({
      model, messages, stream: true, temperature: 0.2, top_p: 0.9, max_completion_tokens: 512,
    });
  });

  it('sends reasoning_effort to reasoning families only', async () => {
    const high = { ...DEFAULTS, reasoningEffort: 'high' as const };
    expect((await sentBody('openai', 'gpt-6.2-sol', high)).body).toEqual({ ...reasoningDefault('gpt-6.2-sol'), reasoning_effort: 'high' });
    expect((await sentBody('openai', 'o3', high)).body).toEqual({ ...reasoningDefault('o3'), reasoning_effort: 'high' });
    expect((await sentBody('openai', 'gpt-4.1', high)).body).not.toHaveProperty('reasoning_effort');
    expect((await sentBody('openai', 'chat-latest', high)).body).not.toHaveProperty('reasoning_effort');
  });
});

describe('Anthropic sends only fields the model accepts', () => {
  it.each([
    'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5',
    'claude-opus-4-8', 'claude-opus-4-7', 'claude-mythos-preview', 'claude-nova-6',
  ])('%s gets no temperature or top_p', async (model) => {
    const { body, headers } = await sentBody('anthropic', model);
    expect(body).toEqual({ model, messages, stream: true, max_tokens: 2048 });
    expect(headers.get('anthropic-version')).toBe('2023-06-01');
  });

  it.each(['claude-sonnet-4-6', 'claude-sonnet-4-5-20250929', 'claude-haiku-4-5-20251001', 'claude-3-5-haiku-20241022', 'claude-3-haiku-20240307'])('%s, an older model, keeps the user sampling values', async (model) => {
    expect((await sentBody('anthropic', model)).body).toEqual({ model, messages, stream: true, max_tokens: 2048, temperature: 0.7, top_p: 1 });
  });

  // "On Opus 4.1, you can specify `temperature` or `top_p`, but not both."
  // https://platform.claude.com/docs/en/release-notes/overview
  it.each(['claude-opus-4-1-20250805', 'claude-opus-4-1'])('%s gets temperature without top_p', async (model) => {
    expect((await sentBody('anthropic', model)).body).toEqual({ model, messages, stream: true, max_tokens: 2048, temperature: 0.7 });
  });
});

describe('Gemini sends sampling fields only to models that still use them', () => {
  const contents = [{ role: 'user', parts: [{ text: PROMPT }] }];

  it.each(['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemma-4-27b-it'])('%s gets maxOutputTokens only', async (model) => {
    expect((await sentBody('google', model)).body).toEqual({ contents, generationConfig: { maxOutputTokens: 2048 } });
  });

  it.each(['gemini-2.5-flash-lite', 'gemini-2.5-pro'])('%s keeps the user sampling values', async (model) => {
    expect((await sentBody('google', model)).body).toEqual({ contents, generationConfig: { temperature: 0.7, maxOutputTokens: 2048, topP: 1 } });
  });
});

describe('Moonshot leaves the fixed sampling values to Kimi', () => {
  it.each(['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'])('%s gets max_completion_tokens and no sampling fields', async (model) => {
    expect((await sentBody('moonshot', model)).body).toEqual({ model, messages, stream: true, max_completion_tokens: 2048 });
  });

  it('maps reasoning effort onto the levels K3 accepts', async () => {
    const withEffort = (reasoningEffort: ModelSettings['reasoningEffort']) => sentBody('moonshot', 'kimi-k3.1-pro', { ...DEFAULTS, reasoningEffort });
    expect((await withEffort('low')).body.reasoning_effort).toBe('low');
    expect((await withEffort('high')).body.reasoning_effort).toBe('high');
    expect((await withEffort('medium')).body).not.toHaveProperty('reasoning_effort');
  });

  it('sends no reasoning_effort to K2 models', async () => {
    const { body } = await sentBody('moonshot', 'kimi-k2.6', { ...DEFAULTS, reasoningEffort: 'high' });
    expect(body).toEqual({ model: 'kimi-k2.6', messages, stream: true, max_completion_tokens: 2048 });
  });
});

describe('the other raceable providers', () => {
  it('Cohere keeps p inside the documented 0.01 to 0.99 range', async () => {
    expect((await sentBody('cohere', 'command-a-03-2025')).body).toEqual({
      model: 'command-a-03-2025', messages, stream: true, temperature: 0.7, max_tokens: 2048, p: 0.99,
    });
    expect((await sentBody('cohere', 'command-a-03-2025', { ...DEFAULTS, topP: 0 })).body.p).toBe(0.01);
  });

  it('Z.AI keeps temperature and top_p inside the documented ranges', async () => {
    expect((await sentBody('zhipu', 'glm-5.3')).body).toEqual({ model: 'glm-5.3', messages, stream: true, temperature: 0.7, max_tokens: 2048, top_p: 1 });
    const clamped = (await sentBody('zhipu', 'glm-5.3', { temperature: 1.6, topP: 0, maxTokens: 2048 })).body;
    expect(clamped.temperature).toBe(1);
    expect(clamped.top_p).toBe(0.01);
  });

  it.each([
    ['groq', 'openai/gpt-oss-120b'],
    ['cerebras', 'gpt-oss-120b'],
    ['fireworks', 'accounts/fireworks/models/glm-5p3'],
    ['together', 'openai/gpt-oss-120b'],
    ['openrouter', 'openai/gpt-6.2-sol'],
    ['mistral', 'mistral-small-latest'],
  ])('%s sends the documented OpenAI-style fields unchanged', async (providerId, model) => {
    const { body } = await sentBody(providerId, model);
    expect(body).toMatchObject({ model, messages, stream: true, temperature: 0.7, max_tokens: 2048, top_p: 1 });
  });
});
