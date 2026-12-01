// Model lists for when a provider's live listing fails, or the provider has no
// list endpoint. A live listing always wins and is never merged with these.
// Each list was checked against the vendor's own model docs on 2026-11-30.
// When one goes stale, cut it down rather than guess. Only list models any new
// account can call: nothing marked enterprise-only, restricted, or existing users only.
const STATIC_MODELS: Record<string, readonly string[]> = {
  // https://developers.openai.com/api/docs/models.md
  openai: ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
  // https://platform.claude.com/docs/en/about-claude/models/overview.md
  anthropic: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  // https://ai.google.dev/gemini-api/docs/models.md.txt. gemini-2.5-flash-lite is left
  // out: "we are limiting access to the 2.5 models to users who have actively used them".
  google: [
    'gemini-4-carbon',
    'gemini-4-neon',
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ],
  // https://console.groq.com/docs/models.md (production text models). The two Llama
  // production models are marked Enterprise with Contact Sales pricing, so not listed.
  groq: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
  // https://inference-docs.cerebras.ai/models/overview.md
  cerebras: ['gpt-oss-120b', 'qwen-3.8-27b'],
  // https://platform.kimi.ai/docs/models.md. The K2 models are "No longer available to
  // newly registered users", so not listed.
  moonshot: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'],
  // https://docs.z.ai/api-reference/llm/chat-completion.md
  zhipu: ['glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx', 'glm-5.2', 'glm-5.1', 'glm-5', 'glm-4.7', 'glm-4.6'],
  // https://openrouter.ai/api/v1/models
  openrouter: [
    'openai/gpt-6.2-sol',
    'openai/gpt-6-luna',
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-haiku-5.5',
    'google/gemini-4-neon',
    'google/gemini-3.8-flash',
    'x-ai/grok-4.7',
    'deepseek/deepseek-v4-pro',
    'openai/gpt-oss-120b',
  ],
  // https://docs.fireworks.ai/getting-started/quickstart.md
  fireworks: ['accounts/fireworks/models/glm-5p3', 'accounts/fireworks/models/glm-5p3-flash', 'accounts/fireworks/models/kimi-k3'],
  // https://docs.cohere.com/docs/models.md (models marked Live)
  cohere: ['command-a-plus-05-2026', 'command-a-03-2025', 'command-a-reasoning-08-2025', 'command-r7b-12-2024', 'command-r-plus-08-2024', 'command-r-08-2024'],
  // https://docs.mistral.ai/models (generally available)
  mistral: ['mistral-large-latest', 'mistral-small-latest', 'ministral-14b-latest', 'ministral-8b-latest', 'ministral-3b-latest'],
  // https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/how-to.md
  perplexity: ['sonar', 'sonar-pro', 'sonar-reasoning-pro', 'sonar-deep-research'],
  // https://docs.x.ai/docs/models.md
  xai: ['grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3', 'grok-4.20-0309-reasoning', 'grok-4.20-0309-non-reasoning'],
  // https://api-docs.deepseek.com/quick_start/pricing.md
  deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
  // https://docs.ai21.com/docs/jamba-foundation-models.md
  ai21: ['jamba-large', 'jamba-mini', 'jamba-large-1.7-2025-07', 'jamba-mini-2-2026-01'],
  // Bedrock IDs as the model vendors publish them:
  // https://platform.claude.com/docs/en/about-claude/models/overview.md
  // https://developers.openai.com/api/docs/models/gpt-6-luna.md
  // https://developers.openai.com/api/docs/models/gpt-6.1-terra.md
  bedrock: [
    'anthropic.claude-opus-5-5',
    'anthropic.claude-sonnet-5-5',
    'anthropic.claude-haiku-5-5',
    'openai.gpt-6.1-terra',
    'openai.gpt-6-luna',
  ],
};

/** A fresh copy of the static list for a provider, or [] when it has none. */
export function staticModels(providerId: string): string[] {
  return Object.hasOwn(STATIC_MODELS, providerId) ? [...STATIC_MODELS[providerId]] : [];
}
