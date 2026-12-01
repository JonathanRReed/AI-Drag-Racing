// utils/providers/anthropic.ts

import {
  ProviderService,
  CompletionResult,
  registerProviderService,
  ModelSettings,
} from '../providerService';
import { redactCredentials } from '../requestSecurity';
import { finalTokenTotal, approxTokensFromText } from '../tokens';
import { parseSseJson } from '../sse';
import { staticModels } from '../staticModels';

// "The `temperature`, `top_p`, and `top_k` sampling parameters are not supported on
// Claude 4.7 and later models and Claude Mythos Preview ... Setting them to a
// non-default value returns a 400 error". On those models "a request that includes
// both `temperature` and `top_p`, even at their defaults" also returns a 400.
// https://platform.claude.com/docs/en/build-with-claude/working-with-messages
// https://platform.claude.com/docs/en/build-with-claude/thinking#sampling-parameters
// Older models still take them under API version 2023-06-01, which this adapter
// sends: "On older models in API versions before `2026-10-21`, the restriction
// applies only while thinking is on", and this request never turns thinking on.
// Only a model ID that parses as a Claude version below 4.7 gets the user's
// values; Fable, Mythos and any unknown name get neither.
const CLAUDE_VERSION = /^claude-(?:(?:opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?|(\d+)(?:-(\d{1,2}))?-(?:opus|sonnet|haiku))(?:-\d{8}|-latest)?$/;

// "On Opus 4.1, you can specify `temperature` or `top_p`, but not both."
// https://platform.claude.com/docs/en/release-notes/overview
const TEMPERATURE_ONLY = /^claude-opus-4-1(?:-\d{8})?$/;

function acceptsSamplingFields(model: string): boolean {
  const match = CLAUDE_VERSION.exec(model);
  if (!match) return false;
  const major = Number(match[1] ?? match[3]);
  const minor = Number(match[2] ?? match[4] ?? 0);
  return major < 4 || (major === 4 && minor < 7);
}

const anthropicService: ProviderService = {
  providerId: 'anthropic',

  async getModels(apiKey: string): Promise<string[]> {
    // List Models endpoint (docs): GET https://api.anthropic.com/v1/models
    // Requires x-api-key and anthropic-version headers.
    try {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        redirect: 'manual',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) throw new Error(`Anthropic models error: ${res.status}`);
      const data = await res.json();
      if (Array.isArray((data as any)?.data)) {
        return (data as any).data
          .map((m: any) => m.id)
          .filter((id: string) => typeof id === 'string');
      }
    } catch (e) {
      console.warn('[Anthropic] Falling back to static model list:', redactCredentials(e, apiKey));
    }
    return staticModels('anthropic');
  },

  async *generate(
    prompt: string,
    model: string,
    apiKey: string,
    signal?: AbortSignal,
    settings?: ModelSettings
  ): AsyncGenerator<CompletionResult> {
    const startTime = Date.now();
    let firstTokenTime: number | undefined;
    let tokenCount = 0;
    let generatedText = '';

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      redirect: 'manual',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        stream: true,
        // max_tokens is required on every Messages request.
        // https://platform.claude.com/docs/en/api/messages
        max_tokens: settings?.maxTokens ?? 4096,
        ...(acceptsSamplingFields(model)
          ? {
              temperature: settings?.temperature ?? 0.7,
              ...(TEMPERATURE_ONLY.test(model) ? {} : { top_p: settings?.topP ?? 1.0 }),
            }
          : {}),
      }),
      signal,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Anthropic API error: ${response.status} ${errorBody}`);
    }

    for await (const chunk of parseSseJson<any>(response, 'Anthropic')) {
      if (chunk.type === 'content_block_delta') {
        const content = chunk.delta?.text;
        if (content) {
          if (!firstTokenTime) {
            firstTokenTime = Date.now();
          }
          tokenCount++; // maintain for TPS-like metrics; final total computed below
          generatedText += content;
          yield { type: 'chunk', content };
        }
      }
    }

    const finishTime = Date.now();
    const total = finalTokenTotal({ prompt, generated: generatedText });
    const inputTokens = approxTokensFromText(prompt);
    const outputTokens = approxTokensFromText(generatedText);
    yield {
      type: 'metrics',
      data: { startTime, firstTokenTime, finishTime, tokenCount: total, inputTokens, outputTokens },
    };
  },
};

registerProviderService(anthropicService);
