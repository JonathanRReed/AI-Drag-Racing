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

// Kimi K3 request rules, from https://platform.kimi.ai/docs/api/models-overview.md
// - temperature and top_p: "\"Fixed\" means the parameter cannot be modified: passing
//   any other value returns an error, so do not pass it explicitly." This holds for
//   the K3 series, kimi-k2.7-code and kimi-k2.6, so no Kimi request carries them.
// - reasoning_effort: the K3 series takes "\"low\" / \"high\" / \"max\" (default
//   \"max\")"; kimi-k2.7-code and kimi-k2.6: "Not supported".
// - max_completion_tokens: "max_tokens ... Deprecated, please refer to
//   max_completion_tokens" (https://platform.kimi.ai/docs/api/chat.md).
const K3_SERIES = /^kimi-k3(?:[.-]|$)/;

function kimiReasoningEffort(model: string, effort: ModelSettings['reasoningEffort']): 'low' | 'high' | undefined {
    if (!K3_SERIES.test(model)) return undefined;
    // K3 has no medium level. Leave it at its default rather than guess a neighbour.
    return effort === 'low' || effort === 'high' ? effort : undefined;
}

const moonshotService: ProviderService = {
    providerId: 'moonshot',

    async getModels(apiKey: string): Promise<string[]> {
        try {
            const response = await fetch('https://api.moonshot.ai/v1/models', {
                redirect: 'manual',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                },
            });
            if (!response.ok) {
                throw new Error('Failed to fetch Moonshot models');
            }
            const { data } = await response.json();
            const ids = Array.isArray(data) ? data.map((model: any) => model?.id).filter((id: unknown) => typeof id === 'string') : [];
            // A live list is shown as it is; the static list covers only a failed or empty one.
            return ids.length ? ids : staticModels('moonshot');
        } catch (e) {
            console.warn('Moonshot fetch models failed, using static list:', redactCredentials(e, apiKey));
            return staticModels('moonshot');
        }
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
        const reasoningEffort = kimiReasoningEffort(model, settings?.reasoningEffort);

        const response = await fetch('https://api.moonshot.ai/v1/chat/completions', {
            redirect: 'manual',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [{ role: 'user', content: prompt }],
                stream: true,
                max_completion_tokens: settings?.maxTokens ?? 4096,
                ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
            }),
            signal,
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(`Moonshot API error: ${response.status} ${errorBody}`);
        }

        for await (const chunk of parseSseJson<any>(response, 'Moonshot')) {
            const content = chunk.choices[0]?.delta?.content;
            if (content) {
                if (!firstTokenTime) {
                    firstTokenTime = Date.now();
                }
                tokenCount++;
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

registerProviderService(moonshotService);
