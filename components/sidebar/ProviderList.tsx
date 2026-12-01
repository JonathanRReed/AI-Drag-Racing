import ModelIdentifier from '../ModelIdentifier';
import { matchesModelIdentifier, modelIdentifierText } from '../../utils/modelIdentifier';
// components/sidebar/ProviderList.tsx
import React, { useState, useMemo } from 'react';
import {
  PROVIDERS,
  RACEABLE_PROVIDER_IDS,
  RACEABLE_PROVIDERS,
  ProviderConfig,
  isRaceableProviderId,
} from '../../utils/providers';
import { fetchModels } from '../../utils/fetchModels';
import { sanitizeModelId, sanitizeModelIds } from '../../utils/requestSecurity';
import { providerSlugs } from '../../utils/providerIcons';
import ApiKeyModal from './ApiKeyModal';

// Icons
const CheckIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="provider-check" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>;


interface ProviderListItemProps {
  provider: ProviderConfig;
  hasApiKey: boolean;
  onAddKey: (provider: ProviderConfig) => void;
  onClearKey: (providerId: string) => void;
}

// Same-origin marks. Only slugs that exist in the vendored set are listed, so
// the fallback chain no longer tries names that were always 404s.
const ICON_SVG = (slug: string) => `/provider-icons/${slug}.svg`;

// Generic icon component that attempts multiple sources in order
const IconImg: React.FC<{
  slugs: readonly string[];
  className?: string;
  alt?: string;
  title?: string;
  width?: number;
  height?: number;
  fallback?: React.ReactNode;
  'aria-hidden'?: boolean | 'true' | 'false';
}> = ({ slugs, className, alt = 'icon', title, width = 20, height = 20, fallback, 'aria-hidden': ariaHidden }) => {
  const [index, setIndex] = useState(0);
  const sources = useMemo(() => {
    return slugs.map(ICON_SVG);
  }, [slugs]);
  const src = sources[index];
  if (!src) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      title={title}
      width={width}
      height={height}
      className={className}
      loading="eager"
      aria-hidden={ariaHidden}
      onError={() => setIndex((i) => i + 1)}
    />
  );
};

const ProviderListItem = React.memo(function ProviderListItem({ provider, hasApiKey, onAddKey, onClearKey }: ProviderListItemProps) {
  return (
    <div className="provider-row">
      <div className="provider-main">
        <IconImg
          slugs={providerSlugs(provider.id)}
          alt={`${provider.displayName} logo`}
          title={provider.displayName}
          width={20}
          height={20}
          className="provider-logo"
          fallback={
            <span className="provider-logo-fallback">
              {provider.displayName.slice(0, 1).toUpperCase()}
            </span>
          }
        />
        <span className="provider-name">{provider.displayName}</span>
        {hasApiKey && <CheckIcon />}
      </div>
      <div className="provider-actions">
        {hasApiKey && (
          <button
            type="button"
            onClick={() => onClearKey(provider.id)}
            aria-label={`Clear API key for ${provider.displayName}`}
            title={`Clear API key for ${provider.displayName}`}
            className="provider-clear focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
          >
            Clear key
          </button>
        )}
        <button
          type="button"
          onClick={() => onAddKey(provider)}
          className="provider-key-button focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
          aria-label={`${hasApiKey ? 'Edit' : 'Add'} API key for ${provider.displayName}`}
          title={`${hasApiKey ? 'Edit' : 'Add'} API key for ${provider.displayName}`}
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" focusable="false">
            <path d="M3 10h14M10 3v14" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
});

type ModelFetchState = { status: 'loading' } | { status: 'error'; message: string };

interface ProviderListProps {
  apiKeys: Record<string, string>;
  dispatch: React.Dispatch<any>; // Using 'any' for simplicity, could be typed with AppAction
  // Selected provider-model pairs from parent for controlled multi-select UI
  selectedPairs: { providerId: string; modelId: string }[];
  suggestedModel?: string;
  suggestedProvider?: string;
}

// Bolt optimization: Pre-allocate static brand slug arrays to eliminate per-render
// array allocations across hundreds of rendered model items.
const BRAND_SLUGS: Record<string, readonly string[]> = {
  openai: ['openai'],
  anthropic: ['anthropic'],
  gemini: ['gemini', 'google'],
  mistral: ['mistral'],
  meta: ['meta'],
  xai: ['xai'],
  deepseek: ['deepseek'],
  cohere: ['cohere'],
  ai21: ['ai21'],
  perplexity: ['perplexity'],
  groq: ['groq'],
  fireworks: ['fireworks'],
  awsBedrock: ['aws', 'bedrock'],
  together: ['together'],
};

// Map model IDs to brand icon slug candidates (best-effort)
function brandSlugsForModel(providerId: string, modelId: string): readonly string[] | undefined {
  const id = modelId.toLowerCase();
  // OpenRouter vendor prefix: vendor/model
  if (providerId === 'openrouter') {
    const vendor = id.split('/')[0] || '';
    if (vendor.includes('openai')) return BRAND_SLUGS.openai;
    if (vendor.includes('anthropic')) return BRAND_SLUGS.anthropic;
    if (vendor.includes('google')) return BRAND_SLUGS.gemini;
    if (vendor.includes('mistral') || vendor.includes('mistralai')) return BRAND_SLUGS.mistral;
    if (vendor.includes('meta') || vendor.includes('llama')) return BRAND_SLUGS.meta;
    if (vendor.includes('xai')) return BRAND_SLUGS.xai;
    if (vendor.includes('deepseek')) return BRAND_SLUGS.deepseek;
    if (vendor.includes('cohere')) return BRAND_SLUGS.cohere;
    if (vendor.includes('ai21')) return BRAND_SLUGS.ai21;
    if (vendor.includes('perplexity')) return BRAND_SLUGS.perplexity;
    if (vendor.includes('groq')) return BRAND_SLUGS.groq;
    if (vendor.includes('firework')) return BRAND_SLUGS.fireworks;
    return undefined;
  }
  // Provider-specific heuristics
  if (providerId === 'google' || id.startsWith('gemini')) return BRAND_SLUGS.gemini;
  if (providerId === 'anthropic' || id.startsWith('claude')) return BRAND_SLUGS.anthropic;
  if (providerId === 'openai' || id.startsWith('gpt') || id.includes('o1') || id.includes('4o')) return BRAND_SLUGS.openai;
  if (providerId === 'mistral' || id.includes('mistral') || id.includes('mixtral')) return BRAND_SLUGS.mistral;
  if (providerId === 'cohere' || id.includes('command')) return BRAND_SLUGS.cohere;
  if (providerId === 'groq') return BRAND_SLUGS.groq;
  if (providerId === 'ai21' || id.includes('jamba') || id.includes('ai21')) return BRAND_SLUGS.ai21;
  if (providerId === 'xai' || id.includes('grok')) return BRAND_SLUGS.xai;
  if (providerId === 'deepseek' || id.includes('deepseek')) return BRAND_SLUGS.deepseek;
  if (providerId === 'bedrock') return BRAND_SLUGS.awsBedrock;
  if (providerId === 'together') return BRAND_SLUGS.together;
  if (providerId === 'fireworks') return BRAND_SLUGS.fireworks;
  return undefined;
}

const ProviderList: React.FC<ProviderListProps> = ({
  apiKeys,
  dispatch,
  selectedPairs,
  suggestedModel,
  suggestedProvider,
}) => {
  const [modalOpenFor, setModalOpenFor] = useState<ProviderConfig | null>(null);
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, string[]>>({});
  const [savedFlash, setSavedFlash] = useState<Record<string, boolean>>({});
  const [enabledByProvider, setEnabledByProvider] = useState<Record<string, boolean>>({});
  const [modelQuery, setModelQuery] = useState<Record<string, string>>({});
  // A key can be valid while the model list still fails to load. That state has
  // to be visible instead of leaving the picker silently missing.
  const [modelFetch, setModelFetch] = useState<Record<string, ModelFetchState>>({});
  const attemptedRef = React.useRef<Set<string>>(new Set());
  // The latest load per provider. A new key or a cleared one moves it on, so an
  // older response that arrives late writes nothing.
  const loadSeqRef = React.useRef<Record<string, number>>({});

  React.useEffect(() => {
    if (!suggestedModel || !suggestedProvider || !isRaceableProviderId(suggestedProvider)) return;
    setModelQuery((previous) => (
      previous[suggestedProvider]
        ? previous
        : { ...previous, [suggestedProvider]: suggestedModel }
    ));
  }, [suggestedModel, suggestedProvider]);

  // Provider IDs are fixed and contain no colon; model IDs may contain any text.
  const selectedSet = useMemo(
    () => new Set(selectedPairs.map(pair => `${pair.providerId}:${pair.modelId}`)),
    [selectedPairs]
  );

  // Providers that are wired up server-side for streaming right now
  const SUPPORTED_FOR_STREAM = useMemo(() => new Set<string>(RACEABLE_PROVIDER_IDS), []);

  const loadModelsForProvider = React.useCallback(async (providerId: string, key: string) => {
    if (!SUPPORTED_FOR_STREAM.has(providerId)) return;
    attemptedRef.current.add(providerId);
    const seq = (loadSeqRef.current[providerId] ?? 0) + 1;
    loadSeqRef.current[providerId] = seq;
    setModelFetch(prev => ({ ...prev, [providerId]: { status: 'loading' } }));
    try {
      const list = sanitizeModelIds(await fetchModels(providerId, key));
      if (loadSeqRef.current[providerId] !== seq) return;
      if (list.length) {
        setModelsByProvider(prev => ({ ...prev, [providerId]: list }));
        localStorage.setItem(`${providerId}_models`, JSON.stringify(list));
        setModelFetch(prev => {
          const next = { ...prev };
          delete next[providerId];
          return next;
        });
        return;
      }
      setModelFetch(prev => ({
        ...prev,
        [providerId]: { status: 'error', message: 'The provider accepted the key but returned no models.' },
      }));
    } catch (e) {
      if (loadSeqRef.current[providerId] !== seq) return;
      setModelFetch(prev => ({
        ...prev,
        [providerId]: {
          status: 'error',
          message: e instanceof Error && e.message ? e.message : 'The model list request did not complete.',
        },
      }));
    }
  }, [SUPPORTED_FOR_STREAM]);

  const handleSaveApiKey = (apiKey: string) => {
    if (modalOpenFor) {
      dispatch({
        type: 'SET_API_KEY',
        payload: { providerId: modalOpenFor.id, apiKey }
      });
      // Keys last only for this tab. They are never written to persistent storage.
      sessionStorage.setItem(`${modalOpenFor.id}_api_key`, apiKey);
      // Fetch models after saving key
      void loadModelsForProvider(modalOpenFor.id, apiKey);
      // Flash Saved ✓
      setSavedFlash(prev => ({ ...prev, [modalOpenFor.id]: true }));
      setTimeout(() => setSavedFlash(prev => ({ ...prev, [modalOpenFor!.id]: false })), 1800);
    }
  };

  const handleClearKey = React.useCallback((providerId: string) => {
    // Clear the tab-scoped key and non-secret local preferences.
    sessionStorage.removeItem(`${providerId}_api_key`);
    localStorage.removeItem(`${providerId}_api_key`);
    localStorage.removeItem(`${providerId}_models`);
    localStorage.removeItem(`${providerId}_selected_models`);
    localStorage.removeItem(`${providerId}_model`); // backward-compat
    loadSeqRef.current[providerId] = (loadSeqRef.current[providerId] ?? 0) + 1;
    // Update app state
    dispatch({ type: 'SET_API_KEY', payload: { providerId, apiKey: '' } });
    dispatch({ type: 'CLEAR_PROVIDER_SELECTIONS', payload: { providerId } });
    setModelsByProvider(prev => ({ ...prev, [providerId]: [] }));
    setEnabledByProvider(prev => ({ ...prev, [providerId]: false }));
    attemptedRef.current.delete(providerId);
    setModelFetch(prev => {
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
    localStorage.setItem(`${providerId}_enabled`, 'false');
  }, [dispatch]);

  // On mount, load keys for this tab and remove any key left by older builds.
  React.useEffect(() => {
    PROVIDERS.forEach(p => {
      const legacyKey = localStorage.getItem(`${p.id}_api_key`);
      if (legacyKey) localStorage.removeItem(`${p.id}_api_key`);
      const savedKey = sessionStorage.getItem(`${p.id}_api_key`);
      if (savedKey) {
        dispatch({ type: 'SET_API_KEY', payload: { providerId: p.id, apiKey: savedKey } });
      }
      // Enabled toggle
      const enabledStr = localStorage.getItem(`${p.id}_enabled`);
      const enabled = enabledStr === null ? true : enabledStr === 'true';
      setEnabledByProvider(prev => ({ ...prev, [p.id]: enabled }));
      dispatch({ type: 'SET_PROVIDER_ENABLED', payload: { providerId: p.id, enabled } });
      // Load cached models if present
      const cachedModels = localStorage.getItem(`${p.id}_models`);
      if (cachedModels) {
        try {
          const models = sanitizeModelIds(JSON.parse(cachedModels));
          setModelsByProvider(prev => ({ ...prev, [p.id]: models }));
          localStorage.setItem(`${p.id}_models`, JSON.stringify(models));
        } catch { }
      }
      // Load cached selected models (multi-select). Backward compat: also read old single-model key
      const savedMulti = localStorage.getItem(`${p.id}_selected_models`);
      const savedSingle = localStorage.getItem(`${p.id}_model`);
      let modelsToSelect: string[] = [];
      // A saved empty list is the user having unchecked everything. Only a missing
      // or unusable saved value falls back to the legacy single-model key.
      let clearedByUser = false;
      try {
        if (savedMulti) {
          const parsed: unknown = JSON.parse(savedMulti);
          clearedByUser = Array.isArray(parsed) && parsed.length === 0;
          modelsToSelect = sanitizeModelIds(parsed);
        }
      } catch { }
      const legacyModel = sanitizeModelId(savedSingle);
      if (!modelsToSelect.length && legacyModel && !clearedByUser) modelsToSelect = [legacyModel];
      try {
        if (savedMulti || savedSingle) {
          localStorage.setItem(`${p.id}_selected_models`, JSON.stringify(modelsToSelect));
        }
        // Once migrated, the legacy value would bring back a selection the user removed.
        if (savedSingle) localStorage.removeItem(`${p.id}_model`);
      } catch { }
      for (const m of modelsToSelect) {
        dispatch({ type: 'TOGGLE_MODEL_SELECTION', payload: { providerId: p.id, modelId: m } });
      }
    });
  }, [dispatch]);

  // When api keys change, fetch models for providers with keys. A cached list is
  // shown at once and still refreshed once per page load, so a returning visitor
  // sees what the provider lists today. After that one attempt, a failure waits
  // for an explicit retry.
  React.useEffect(() => {
    PROVIDERS.forEach((p) => {
      const key = apiKeys[p.id];
      if (!key) return;
      if (!SUPPORTED_FOR_STREAM.has(p.id)) return; // only fetch for supported providers
      if (attemptedRef.current.has(p.id)) return;
      void loadModelsForProvider(p.id, key);
    });
  }, [apiKeys, SUPPORTED_FOR_STREAM, loadModelsForProvider]);

  const retryModelsForProvider = (providerId: string) => {
    const key = apiKeys[providerId];
    if (!key) return;
    attemptedRef.current.delete(providerId);
    void loadModelsForProvider(providerId, key);
  };

  const handleToggleModel = (providerId: string, modelId: string, checked: boolean) => {
    // Compute next selection list for persistence
    const current = selectedPairs.filter(p => p.providerId === providerId).map(p => p.modelId);
    const next = checked ? Array.from(new Set([...current, modelId])) : current.filter(m => m !== modelId);
    localStorage.setItem(`${providerId}_selected_models`, JSON.stringify(next));
    dispatch({ type: 'TOGGLE_MODEL_SELECTION', payload: { providerId, modelId } });
  };

  const handleToggleEnabled = (providerId: string, enabled: boolean) => {
    setEnabledByProvider(prev => ({ ...prev, [providerId]: enabled }));
    localStorage.setItem(`${providerId}_enabled`, String(enabled));
    dispatch({ type: 'SET_PROVIDER_ENABLED', payload: { providerId, enabled } });
  };

  // A failed load keeps its retry, also when an older list or a selection is still shown.
  const modelFetchError = (provider: ProviderConfig) => {
    const fetchState = modelFetch[provider.id];
    if (fetchState?.status !== 'error') return null;
    return (
      <div className="px-2 py-1 text-xs text-red-400">
        <p>
          Could not load the model list for {provider.displayName}.{' '}
          {fetchState.message}
        </p>
        <button
          type="button"
          onClick={() => retryModelsForProvider(provider.id)}
          aria-label={`Retry model list for ${provider.displayName}`}
          title={`Retry model list for ${provider.displayName}`}
          className="mt-1 inline-flex min-h-[var(--control-h)] items-center rounded-md border border-white/10 px-3 text-xs text-gray-200 hover:border-white/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
        >
          Retry model list
        </button>
      </div>
    );
  };

  return (
    <div className="provider-panel">
      <div className="provider-panel-header">
        <h2 className="provider-panel-title">Racers</h2>
        <p className="provider-panel-subtitle">Add a key, then pick models</p>
      </div>
      <ul className="provider-list">
        {RACEABLE_PROVIDERS.map((provider) => (
          <li key={provider.id}>
            <ProviderListItem
              provider={provider}
              hasApiKey={!!apiKeys[provider.id]}
              onAddKey={setModalOpenFor}
              onClearKey={handleClearKey}
            />
            {/* Model selector appears when key is present and provider is supported.
                A key that cannot list models says so instead of showing nothing. */}
            {apiKeys[provider.id] && SUPPORTED_FOR_STREAM.has(provider.id) && (modelsByProvider[provider.id]?.length || selectedPairs.some(pair => pair.providerId === provider.id) ? (
              <div className="provider-models">
                <p className="eco-label mb-1">Models</p>
                <div>
                  <input
                    type="text"
                    value={modelQuery[provider.id] || ''}
                    onChange={(e) => setModelQuery(prev => ({ ...prev, [provider.id]: e.target.value }))}
                    placeholder="Search models"
                    aria-label={`Search models for ${provider.displayName}`}
                    className="provider-model-search"
                  />
                </div>
                <div className="provider-model-list">
                  {(() => {
                    const catalog = modelsByProvider[provider.id] || [];
                    // A selection the current list no longer offers still races, so it
                    // stays on screen with its checkbox until the user removes it. It
                    // is never written back into the cached catalog.
                    const listedSet = new Set(catalog);
                    const unlisted = selectedPairs
                      .filter(pair => pair.providerId === provider.id && !listedSet.has(pair.modelId))
                      .map(pair => pair.modelId);
                    const list = unlisted.length ? [...unlisted, ...catalog] : catalog;
                    const q = (modelQuery[provider.id] || '').toLowerCase().trim();
                    const filtered = q ? list.filter(m => matchesModelIdentifier(m, q)) : list;
                    if (!filtered.length) {
                      return (
                        <div className="provider-model-empty">No models match</div>
                      );
                    }
                    return filtered.map((m) => {
                      const checked = selectedSet.has(`${provider.id}:${m}`);
                      const brandSlugs = brandSlugsForModel(provider.id, m);
                      const slugs = brandSlugs?.length ? brandSlugs : providerSlugs(provider.id);
                      return (
                        <label key={m}>
                          <input
                            type="checkbox"
                            className="accent-signal"
                            checked={checked}
                            aria-label={modelIdentifierText(m)}
                            onChange={(e) => handleToggleModel(provider.id, m, e.target.checked)}
                          />
                          <IconImg slugs={slugs} alt="" aria-hidden="true" width={14} height={14} className="mark-ink h-3.5 w-3.5 shrink-0" />
                          <ModelIdentifier className="min-w-0 break-all leading-5" value={m} />
                        </label>
                      );
                    });
                  })()}
                </div>
                {/* Enable toggle and saved chip */}
                <div className="provider-model-foot">
                  <label>
                    <input
                      type="checkbox"
                      className="accent-signal"
                      checked={enabledByProvider[provider.id] ?? true}
                      onChange={(e) => handleToggleEnabled(provider.id, e.target.checked)}
                      aria-label={`Enable ${provider.displayName} for race`}
                    />
                    Enable for race
                  </label>
                  {savedFlash[provider.id] && (
                    <span className="text-green-400">Saved for this tab</span>
                  )}
                </div>
                {modelFetchError(provider)}
              </div>
            ) : modelFetch[provider.id]?.status === 'loading' ? (
              <div className="flex items-center gap-2 px-2 py-1 text-xs text-gray-400" role="status">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border-2 border-white/20 border-t-white/70 animate-spin"
                  aria-hidden="true"
                />
                Loading models for {provider.displayName}
              </div>
            ) : modelFetchError(provider))}
          </li>
        ))}
      </ul>
      {modalOpenFor && (
        <ApiKeyModal
          isOpen={!!modalOpenFor}
          onClose={() => setModalOpenFor(null)}
          providerName={modalOpenFor.displayName}
          onSave={handleSaveApiKey}
        />
      )}
    </div>
  );
};

export default React.memo(ProviderList);
