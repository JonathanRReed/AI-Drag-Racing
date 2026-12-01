import {
    ProviderService,
    CompletionResult,
    registerProviderService,
    ModelSettings,
} from '../providerService';
import { finalTokenTotal, approxTokensFromText } from '../tokens';
import { parseSseJson } from '../sse';
import { staticModels } from '../staticModels';

const zhipuService: ProviderService = {
    providerId: 'zhipu',

    async getModels(_apiKey: string): Promise<string[]> {
        // Z.AI has no list endpoint this app calls, so the checked static list is it.
        return staticModels('zhipu');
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

        // Zhipu / GLM-4 endpoint
        const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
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
                // temperature "must be a positive number within the range: `[0.0, 1.0]`";
                // top_p "value range is: `[0.01, 1.0]`". The race slider goes to 2.
                // https://docs.z.ai/api-reference/llm/chat-completion
                temperature: Math.min(1, settings?.temperature ?? 0.7),
                max_tokens: settings?.maxTokens ?? 4096,
                top_p: Math.max(0.01, settings?.topP ?? 1.0),
                // Reasoning/thinking support for GLM-4.6-thinking
                ...(model.includes('thinking') ? {
                    do_sample: true,
                } : {}),
            }),
            signal,
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(`Zhipu API error: ${response.status} ${errorBody}`);
        }

        for await (const chunk of parseSseJson<any>(response, 'Zhipu')) {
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

registerProviderService(zhipuService);
