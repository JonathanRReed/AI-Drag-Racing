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
const EMPTY_MODELS: readonly string[] = [];
const EMPTY_SELECTED_SET: ReadonlySet<string> = new Set();

const IconImg = React.memo(function IconImg({
  slugs,
  className,
  alt = 'icon',
  title,
  width = 20,
  height = 20,
  fallback,
  'aria-hidden': ariaHidden,
}: {
  slugs: readonly string[];
  className?: string;
  alt?: string;
  title?: string;
  width?: number;
  height?: number;
  fallback?: React.ReactNode;
  'aria-hidden'?: boolean | 'true' | 'false';
}) {
  const [index, setIndex] = useState(0);
  const slug = slugs[index];
  if (!slug) return <>{fallback}</>;
  return (
    <img
      src={ICON_SVG(slug)}
      alt={alt}
      title={title}
      width={width}
      height={height}
      className={className}
      loading="lazy"
      decoding="async"
      aria-hidden={ariaHidden}
      onError={() => setIndex((i) => i + 1)}
    />
  );
});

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
            <path d={hasApiKey ? 'M3 17l4-1L17 6l-3-3L4 13z' : 'M3 10h14M10 3v14'} strokeLinecap="round" />
          </svg>
          {hasApiKey ? 'Edit' : 'Add key'}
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

const ModelOptionRow = React.memo(function ModelOptionRow({
  providerId,
  modelId,
  checked,
  onToggle,
}: {
  providerId: string;
  modelId: string;
  checked: boolean;
  onToggle: (providerId: string, modelId: string, checked: boolean) => void;
}) {
  const brandSlugs = brandSlugsForModel(providerId, modelId);
  const slugs = brandSlugs?.length ? brandSlugs : providerSlugs(providerId);
  return (
    <label>
      <input
        type="checkbox"
        className="accent-signal"
        checked={checked}
        aria-label={modelIdentifierText(modelId)}
        onChange={(e) => onToggle(providerId, modelId, e.target.checked)}
      />
      <IconImg slugs={slugs} alt="" aria-hidden="true" width={14} height={14} className="mark-ink h-3.5 w-3.5 shrink-0" />
      <ModelIdentifier className="min-w-0 break-all leading-5" value={modelId} />
    </label>
  );
});

const ProviderSection = React.memo(function ProviderSection({
  provider,
  hasApiKey,
  isSupported,
  catalog,
  selectedModels,
  selectedSet,
  query,
  enabled,
  fetchState,
  savedFlash,
  onAddKey,
  onClearKey,
  onQueryChange,
  onToggleModel,
  onToggleEnabled,
  onRetry,
}: {
  provider: ProviderConfig;
  hasApiKey: boolean;
  isSupported: boolean;
  catalog: readonly string[];
  selectedModels: readonly string[];
  selectedSet: ReadonlySet<string>;
  query: string;
  enabled: boolean;
  fetchState: ModelFetchState | undefined;
  savedFlash: boolean;
  onAddKey: (provider: ProviderConfig) => void;
  onClearKey: (providerId: string) => void;
  onQueryChange: (providerId: string, value: string) => void;
  onToggleModel: (providerId: string, modelId: string, checked: boolean) => void;
  onToggleEnabled: (providerId: string, enabled: boolean) => void;
  onRetry: (providerId: string) => void;
}) {
  const showModels = hasApiKey && isSupported && (catalog.length > 0 || selectedModels.length > 0);

  const listedSet = useMemo(() => new Set(catalog), [catalog]);

  const list = useMemo(() => {
    if (!showModels) return EMPTY_MODELS;
    if (!selectedModels.length) return catalog;
    // A selection the current list no longer offers still races, so it
    // stays on screen with its checkbox until the user removes it. It
    // is never written back into the cached catalog.
    let unlisted: string[] | null = null;
    for (const modelId of selectedModels) {
      if (!listedSet.has(modelId)) {
        if (!unlisted) unlisted = [];
        unlisted.push(modelId);
      }
    }
    return unlisted ? [...unlisted, ...catalog] : catalog;
  }, [showModels, catalog, listedSet, selectedModels]);

  const filtered = useMemo(() => {
    if (!showModels) return EMPTY_MODELS;
    const q = query.toLowerCase().trim();
    return q ? list.filter(m => matchesModelIdentifier(m, q)) : list;
  }, [showModels, list, query]);

  const errorBanner = fetchState?.status === 'error' ? (
    <div className="px-2 py-1 text-xs text-red-400">
      <p>
        Could not load the model list for {provider.displayName}.{' '}
        {fetchState.message}
      </p>
      <button
        type="button"
        onClick={() => onRetry(provider.id)}
        aria-label={`Retry model list for ${provider.displayName}`}
        title={`Retry model list for ${provider.displayName}`}
        className="mt-1 inline-flex min-h-[var(--control-h)] items-center rounded-md border border-white/10 px-3 text-xs text-gray-200 hover:border-white/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
      >
        Retry model list
      </button>
    </div>
  ) : null;

  return (
    <li>
      <ProviderListItem
        provider={provider}
        hasApiKey={hasApiKey}
        onAddKey={onAddKey}
        onClearKey={onClearKey}
      />
      {/* Model selector appears when key is present and provider is supported.
          A key that cannot list models says so instead of showing nothing. */}
      {hasApiKey && isSupported && (showModels ? (
        <div className="provider-models">
          <p className="eco-label mb-1">Models</p>
          <div>
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(provider.id, e.target.value)}
              placeholder="Search models"
              aria-label={`Search models for ${provider.displayName}`}
              className="provider-model-search"
            />
          </div>
          <div className="provider-model-list">
            {filtered.length === 0 ? (
              <div className="provider-model-empty">No models match</div>
            ) : (
              filtered.map((m) => (
                <ModelOptionRow
                  key={m}
                  providerId={provider.id}
                  modelId={m}
                  checked={selectedSet.has(m)}
                  onToggle={onToggleModel}
                />
              ))
            )}
          </div>
          <div className="provider-model-foot">
            <label>
              <input
                type="checkbox"
                className="accent-signal"
                checked={enabled}
                onChange={(e) => onToggleEnabled(provider.id, e.target.checked)}
                aria-label={`Enable ${provider.displayName} for race`}
              />
              Enable for race
            </label>
            {savedFlash && (
              <span className="text-green-400">Saved for this tab</span>
            )}
          </div>
          {errorBanner}
        </div>
      ) : fetchState?.status === 'loading' ? (
        <div className="flex items-center gap-2 px-2 py-1 text-xs text-gray-400" role="status">
          <span
            className="h-3 w-3 shrink-0 rounded-full border-2 border-white/20 border-t-white/70 animate-spin"
            aria-hidden="true"
          />
          Loading models for {provider.displayName}
        </div>
      ) : errorBanner)}
    </li>
  );
});

const SUPPORTED_FOR_STREAM_SET = new Set<string>(RACEABLE_PROVIDER_IDS);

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
  const apiKeysRef = React.useRef(apiKeys);
  apiKeysRef.current = apiKeys;
  const selectedPairsRef = React.useRef(selectedPairs);
  selectedPairsRef.current = selectedPairs;
  const prevSelectionCacheRef = React.useRef<Record<string, { models: readonly string[]; set: ReadonlySet<string> }>>({});

  React.useEffect(() => {
    if (!suggestedModel || !suggestedProvider || !isRaceableProviderId(suggestedProvider)) return;
    setModelQuery((previous) => (
      previous[suggestedProvider]
        ? previous
        : { ...previous, [suggestedProvider]: suggestedModel }
    ));
  }, [suggestedModel, suggestedProvider]);

  // Preserve per-provider selection references when unrelated providers change so
  // toggling a checkbox only re-renders that provider's section and row.
  const selectionsByProvider = useMemo(() => {
    const grouped: Record<string, string[]> = {};
    for (const pair of selectedPairs) {
      let arr = grouped[pair.providerId];
      if (!arr) {
        arr = [];
        grouped[pair.providerId] = arr;
      }
      arr.push(pair.modelId);
    }
    const prevCache = prevSelectionCacheRef.current;
    const nextCache: Record<string, { models: readonly string[]; set: ReadonlySet<string> }> = {};
    for (const providerId of Object.keys(grouped)) {
      const nextModels = grouped[providerId];
      const prevEntry = prevCache[providerId];
      if (
        prevEntry &&
        prevEntry.models.length === nextModels.length &&
        prevEntry.models.every((m, idx) => m === nextModels[idx])
      ) {
        nextCache[providerId] = prevEntry;
      } else {
        nextCache[providerId] = { models: nextModels, set: new Set(nextModels) };
      }
    }
    prevSelectionCacheRef.current = nextCache;
    return nextCache;
  }, [selectedPairs]);

  const loadModelsForProvider = React.useCallback(async (providerId: string, key: string) => {
    if (!SUPPORTED_FOR_STREAM_SET.has(providerId)) return;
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
  }, []);

  const handleSaveApiKey = (apiKey: string) => {
    if (modalOpenFor) {
      dispatch({
        type: 'SET_API_KEY',
        payload: { providerId: modalOpenFor.id, apiKey }
      });
      // Keys last only for this tab. They are never written to persistent storage.
      sessionStorage.setItem(`${modalOpenFor.id}_api_key`, apiKey);
      void loadModelsForProvider(modalOpenFor.id, apiKey);
      setSavedFlash(prev => ({ ...prev, [modalOpenFor.id]: true }));
      setTimeout(() => setSavedFlash(prev => ({ ...prev, [modalOpenFor!.id]: false })), 1800);
    }
  };

  const handleClearKey = React.useCallback((providerId: string) => {
    sessionStorage.removeItem(`${providerId}_api_key`);
    localStorage.removeItem(`${providerId}_api_key`);
    localStorage.removeItem(`${providerId}_models`);
    localStorage.removeItem(`${providerId}_selected_models`);
    localStorage.removeItem(`${providerId}_model`); // backward-compat
    loadSeqRef.current[providerId] = (loadSeqRef.current[providerId] ?? 0) + 1;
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
  // Batch local state updates and skip no-op default dispatches on clean startup.
  React.useEffect(() => {
    const nextEnabled: Record<string, boolean> = {};
    let hasCustomEnabled = false;
    const nextModels: Record<string, string[]> = {};
    let hasCachedModels = false;

    PROVIDERS.forEach(p => {
      const legacyKey = localStorage.getItem(`${p.id}_api_key`);
      if (legacyKey) localStorage.removeItem(`${p.id}_api_key`);
      const savedKey = sessionStorage.getItem(`${p.id}_api_key`);
      if (savedKey) {
        dispatch({ type: 'SET_API_KEY', payload: { providerId: p.id, apiKey: savedKey } });
      }
      const enabledStr = localStorage.getItem(`${p.id}_enabled`);
      if (enabledStr === 'false') {
        nextEnabled[p.id] = false;
        hasCustomEnabled = true;
        dispatch({ type: 'SET_PROVIDER_ENABLED', payload: { providerId: p.id, enabled: false } });
      }
      const cachedModels = localStorage.getItem(`${p.id}_models`);
      if (cachedModels) {
        try {
          const models = sanitizeModelIds(JSON.parse(cachedModels));
          nextModels[p.id] = models;
          hasCachedModels = true;
          const serialized = JSON.stringify(models);
          if (serialized !== cachedModels) {
            localStorage.setItem(`${p.id}_models`, serialized);
          }
        } catch { }
      }
      // Load cached selected models (multi-select). Backward compat: also read old single-model key
      const savedMulti = localStorage.getItem(`${p.id}_selected_models`);
      const savedSingle = localStorage.getItem(`${p.id}_model`);
      if (savedMulti || savedSingle) {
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
          const serializedSelected = JSON.stringify(modelsToSelect);
          if (serializedSelected !== savedMulti) {
            localStorage.setItem(`${p.id}_selected_models`, serializedSelected);
          }
          // Once migrated, the legacy value would bring back a selection the user removed.
          if (savedSingle) localStorage.removeItem(`${p.id}_model`);
        } catch { }
        for (const m of modelsToSelect) {
          dispatch({ type: 'TOGGLE_MODEL_SELECTION', payload: { providerId: p.id, modelId: m } });
        }
      }
    });

    if (hasCustomEnabled) {
      setEnabledByProvider(prev => ({ ...prev, ...nextEnabled }));
    }
    if (hasCachedModels) {
      setModelsByProvider(prev => ({ ...prev, ...nextModels }));
    }
  }, [dispatch]);

  // When api keys change, fetch models for providers with keys. A cached list is
  // shown at once and still refreshed once per page load, so a returning visitor
  // sees what the provider lists today. After that one attempt, a failure waits
  // for an explicit retry.
  React.useEffect(() => {
    PROVIDERS.forEach((p) => {
      const key = apiKeys[p.id];
      if (!key) return;
      if (!SUPPORTED_FOR_STREAM_SET.has(p.id)) return;
      if (attemptedRef.current.has(p.id)) return;
      void loadModelsForProvider(p.id, key);
    });
  }, [apiKeys, loadModelsForProvider]);

  const retryModelsForProvider = React.useCallback((providerId: string) => {
    const key = apiKeysRef.current[providerId];
    if (!key) return;
    attemptedRef.current.delete(providerId);
    void loadModelsForProvider(providerId, key);
  }, [loadModelsForProvider]);

  const handleQueryChange = React.useCallback((providerId: string, value: string) => {
    setModelQuery(prev => (prev[providerId] === value ? prev : { ...prev, [providerId]: value }));
  }, []);

  const handleToggleModel = React.useCallback((providerId: string, modelId: string, checked: boolean) => {
    const current = selectedPairsRef.current.filter(p => p.providerId === providerId).map(p => p.modelId);
    const next = checked ? Array.from(new Set([...current, modelId])) : current.filter(m => m !== modelId);
    localStorage.setItem(`${providerId}_selected_models`, JSON.stringify(next));
    dispatch({ type: 'TOGGLE_MODEL_SELECTION', payload: { providerId, modelId } });
  }, [dispatch]);

  const handleToggleEnabled = React.useCallback((providerId: string, enabled: boolean) => {
    setEnabledByProvider(prev => ({ ...prev, [providerId]: enabled }));
    localStorage.setItem(`${providerId}_enabled`, String(enabled));
    dispatch({ type: 'SET_PROVIDER_ENABLED', payload: { providerId, enabled } });
  }, [dispatch]);

  return (
    <div className="provider-panel">
      <div className="provider-panel-header">
        <h2 className="provider-panel-title">Providers</h2>
        <p className="provider-panel-subtitle">Add an API key to choose models.</p>
      </div>
      <ul className="provider-list">
        {RACEABLE_PROVIDERS.map((provider) => {
          const selection = selectionsByProvider[provider.id];
          return (
            <ProviderSection
              key={provider.id}
              provider={provider}
              hasApiKey={!!apiKeys[provider.id]}
              isSupported={SUPPORTED_FOR_STREAM_SET.has(provider.id)}
              catalog={modelsByProvider[provider.id] ?? EMPTY_MODELS}
              selectedModels={selection?.models ?? EMPTY_MODELS}
              selectedSet={selection?.set ?? EMPTY_SELECTED_SET}
              query={modelQuery[provider.id] ?? ''}
              enabled={enabledByProvider[provider.id] ?? true}
              fetchState={modelFetch[provider.id]}
              savedFlash={!!savedFlash[provider.id]}
              onAddKey={setModalOpenFor}
              onClearKey={handleClearKey}
              onQueryChange={handleQueryChange}
              onToggleModel={handleToggleModel}
              onToggleEnabled={handleToggleEnabled}
              onRetry={retryModelsForProvider}
            />
          );
        })}
      </ul>
      <p className="provider-privacy">Keys stay in this tab. Closing it clears them.</p>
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
