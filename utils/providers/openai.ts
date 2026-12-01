// utils/providers/openai.ts

import {
  ProviderService,
  CompletionResult,
  registerProviderService,
  ModelSettings,
} from '../providerService';
import { finalTokenTotal, approxTokensFromText } from '../tokens';
import { parseSseJson } from '../sse';

// Request rules for Chat Completions, by documented model family.
//
// max_completion_tokens: "max_tokens ... is now deprecated in favor of
// `max_completion_tokens`, and is not compatible with o-series models."
// https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
//
// Sampling fields on reasoning families:
// - GPT-6.2: "When migrating Chat Completions requests, omit `temperature`, `top_p`,
//   `logprobs`, and `top_logprobs`."
//   https://developers.openai.com/api/docs/guides/latest-model#migration-quickstart
// - GPT-6 and 6.1: "When reasoning effort is not `none`, remove `temperature`, `top_p`,
//   and `top_logprobs`." Their default effort is `medium`.
//   https://developers.openai.com/api/docs/guides/latest-model/gpt-6-astra
// - GPT-5: "Requests to GPT-5.2 or GPT-5.1 with any other reasoning effort setting, or to
//   older GPT-5 models ... that include these fields will raise an error."
//   https://developers.openai.com/api/docs/guides/latest-model/gpt-5.2
// The race never sends effort `none`, so no reasoning family gets sampling fields.
// GPT-4.1 is documented as the "Smartest non-reasoning model" and keeps them:
// https://developers.openai.com/api/docs/models/gpt-4.1
// Anything else, such as chat-latest or a family not listed here, gets neither
// sampling fields nor reasoning_effort, so an unknown model cannot fail the lane
// on a field it rejects.
const NON_REASONING_FAMILY = /^(gpt-4(\.1|o)?|gpt-3\.5)(-|$)/;

function isReasoningFamily(model: string): boolean {
  if (/^o\d/.test(model)) return true;
  const major = /^gpt-(\d+)(?:[.-]|$)/.exec(model);
  return major ? Number(major[1]) >= 5 : false;
}

function openAIChatBody(model: string, prompt: string, settings?: ModelSettings): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: prompt }],
    stream: true,
  };
  if (NON_REASONING_FAMILY.test(model)) {
    body.temperature = settings?.temperature ?? 0.7;
    body.top_p = settings?.topP ?? 1.0;
  }
  body.max_completion_tokens = settings?.maxTokens ?? 2048;
  // "Use `reasoning.effort` in Responses or `reasoning_effort` in Chat Completions."
  // https://developers.openai.com/api/docs/guides/latest-model#migration-quickstart
  if (settings?.reasoningEffort && isReasoningFamily(model)) {
    body.reasoning_effort = settings.reasoningEffort;
  }
  return body;
}

const openAIService: ProviderService = {
  providerId: 'openai',

  async getModels(apiKey: string): Promise<string[]> {
    const response = await fetch('https://api.openai.com/v1/models', {
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!response.ok) {
      throw new Error('Failed to fetch OpenAI models');
    }
    const { data } = await response.json();
    // Filter for gpt models which are for chat completions
    return data.map((model: any) => model.id).filter((id: string) => id.startsWith('gpt'));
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

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      redirect: 'manual',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(openAIChatBody(model, prompt, settings)),
      signal,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`OpenAI API error: ${response.status} ${errorBody}`);
    }

    for await (const chunk of parseSseJson<any>(response, 'OpenAI')) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        if (!firstTokenTime) {
          firstTokenTime = Date.now();
        }
        tokenCount++; // maintain for TPS-style metrics; final total computed below
        generatedText += content;
        yield { type: 'chunk', content };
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

registerProviderService(openAIService);
