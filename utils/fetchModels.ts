// Utility to fetch available model names for each provider
// Centralized approach: use provider config
import { getProviderById } from './providers';
import { redactCredentials } from './requestSecurity';
import { staticModels } from './staticModels';

export async function fetchModels(providerId: string, apiKey: string, endpoint?: string): Promise<string[]> {
  const provider = getProviderById(providerId);
  if (!provider || !provider.fetcher) return [];
  try {
    // Pass endpoint for Azure
    if (providerId === 'azure') {
      return await provider.fetcher(apiKey, endpoint);
    }
    return await provider.fetcher(apiKey);
  } catch (e) {
    // Ignore error, return empty
  }
  return [];
}

// Export provider-specific fetchers for provider config
// Helper to call our own proxy
async function fetchViaProxy(providerId: string, apiKey: string): Promise<string[]> {
  try {
    const res = await fetch('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId, apiKey: apiKey.trim() }),
    });
    if (!res.ok) throw new Error('Proxy error');
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.data || [];
  } catch (e) {
    console.error(`Fetch failed for ${providerId}:`, redactCredentials(e, apiKey));
    // Return empty to let specific fallbacks handle it if needed
    throw e;
  }
}

// OpenAI's model list (https://developers.openai.com/api/docs/models/all) mixes chat
// models with image, audio, realtime, transcription, embedding and moderation ones.
// Keep the chat families: gpt-*, the o-series, and the documented `chat-latest`
// alias (https://developers.openai.com/api/docs/models/chat-latest), minus the
// gpt-* names that answer in audio or images.
const OPENAI_CHAT_MODEL = /^(?:gpt-|o\d|chat-latest$)/;
const OPENAI_NON_TEXT_MODEL = /^gpt-(?:image|audio|realtime|live|transcribe|tts)(?:-|$)/;

export async function fetchOpenAIModels(apiKey: string): Promise<string[]> {
  try {
    const models = await fetchViaProxy('openai', apiKey);
    const chat = models.filter(id =>
      (OPENAI_CHAT_MODEL.test(id) || id.includes('reasoning') || id.includes('thinking')) &&
      !OPENAI_NON_TEXT_MODEL.test(id)
    );
    // A key that lists nothing raceable still gets a picker to choose from.
    return chat.length ? chat : staticModels('openai');
  } catch (e) {
    return staticModels('openai');
  }
}

export async function fetchGroqModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('groq', apiKey);
  } catch (e) {
    console.warn('[Groq] fetchGroqModels failed, using static fallback:', redactCredentials(e, apiKey));
    return staticModels('groq');
  }
}

export async function fetchAnthropicModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('anthropic', apiKey);
  } catch (e) {
    return staticModels('anthropic');
  }
}

// Google Gemini models
export async function fetchGoogleModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('google', apiKey);
  } catch (e) {
    return staticModels('google');
  }
}

// Azure OpenAI - requires custom endpoint
export async function fetchAzureModels(_apiKey: string, _endpoint?: string): Promise<string[]> {
  // Azure requires deployment names which are user-configured
  return [];
}

// OpenRouter models
export async function fetchOpenRouterModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('openrouter', apiKey);
  } catch (e) {
    return staticModels('openrouter');
  }
}

// Fireworks AI models
export async function fetchFireworksModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('fireworks', apiKey);
  } catch (e) {
    return staticModels('fireworks');
  }
}

// Cohere models
export async function fetchCohereModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('cohere', apiKey);
  } catch (e) {
    return staticModels('cohere');
  }
}

// Mistral models
export async function fetchMistralModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('mistral', apiKey);
  } catch (e) {
    return staticModels('mistral');
  }
}

// AWS Bedrock models - requires AWS credentials
export async function fetchBedrockModels(_apiKey: string): Promise<string[]> {
  // Bedrock uses AWS SDK and has specific model IDs
  return staticModels('bedrock');
}

export async function fetchMoonshotModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('moonshot', apiKey);
  } catch (e) {
    console.warn('[Moonshot] fetchMoonshotModels failed, using fallback:', redactCredentials(e, apiKey));
    return staticModels('moonshot');
  }
}

export async function fetchZhipuModels(apiKey: string): Promise<string[]> {
  try {
    const models = await fetchViaProxy('zhipu', apiKey);
    if (models.length === 0) return staticModels('zhipu');
    return models;
  } catch (e) {
    console.warn('[Zhipu] fetchZhipuModels failed, using fallback:', redactCredentials(e, apiKey));
    return staticModels('zhipu');
  }
}
// --- END PATCH ---

// --- BEGIN PATCH: Together AI Types and Inference ---
// TogetherModel: Structure of a model from Together AI
export interface TogetherModel {
  id: string;
  object: string;
  owned_by?: string;
  permission?: any[];
  // Add more fields as needed
}

// Fetch models from Together AI with typing and error handling
export async function fetchTogetherModels(apiKey: string): Promise<string[]> {
  return fetchViaProxy('together', apiKey);
}

// Perform inference using Together AI /chat/completions endpoint
export async function performTogetherInference({
  apiKey,
  model,
  messages
}: {
  apiKey: string;
  model: string;
  messages: { role: string; content: string }[];
}): Promise<string> {
  // Heuristic: treat models as chat if name contains 'chat', 'instruct', or 'mistral-large', else completion
  const isChatModel = /chat|instruct|mistral-large|llama-3-70b|llama-3-8b|llama-2-70b-chat|llama-2-13b-chat|llama-2-7b-chat/i.test(model);
  let url, payload;
  if (isChatModel) {
    url = 'https://api.together.xyz/v1/chat/completions';
    payload = { model, messages };
  } else {
    url = 'https://api.together.xyz/v1/completions';
    payload = { model, prompt: messages[0]?.content || '' };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('Together AI inference failed');
  const data = await res.json();
  // Response extraction
  if (isChatModel) {
    if (!data.choices || !data.choices[0]?.message?.content) throw new Error('Malformed Together AI chat response');
    return data.choices[0].message.content;
  } else {
    if (!data.choices || !data.choices[0]?.text) throw new Error('Malformed Together AI completion response');
    return data.choices[0].text;
  }
}

// --- Additional provider model fetcher stubs ---
export async function fetchPerplexityModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('perplexity', apiKey);
  } catch (e) {
    return staticModels('perplexity');
  }
}

export async function fetchXaiModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('xai', apiKey);
  } catch (e) {
    return staticModels('xai');
  }
}

export async function fetchDeepSeekModels(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('deepseek', apiKey);
  } catch (e) {
    return staticModels('deepseek');
  }
}

export async function fetchAI21Models(apiKey: string): Promise<string[]> {
  try {
    return await fetchViaProxy('ai21', apiKey);
  } catch (e) {
    return staticModels('ai21');
  }
}

// Cerebras model listing - static list since they have fixed models
export async function fetchCerebrasModels(_apiKey: string): Promise<string[]> {
  return staticModels('cerebras');
}
// --- END PATCH ---
