import React, { useMemo } from 'react';
import RaceLane from './RaceLane';
import LineupGuide from './LineupGuide';
import { CompletionMetrics } from '../../utils/providerService';
import { getProviderColor } from '../../utils/providerColors';
import type { BrowserTiming } from '../../utils/raceReceipts';

export interface ResultState {
  id: string; // A unique ID for this result, e.g., providerId-modelName
  providerName: string;
  modelName: string;
  responseText: string;
  metrics: CompletionMetrics | null;
  isLoading: boolean;
  error: string | null;
  browserTiming: BrowserTiming | null;
  edgeRegion: string | null;
}

interface ResultsDisplayProps {
  results: ResultState[];
  hideFailed?: boolean;
  force?: { version: number; collapsed: boolean };
  // When the pace chart leads the layout, lanes start collapsed as readable drawers.
  compact?: boolean;
  // Optional: run the simulated test race (shown in the empty state for keyless visitors).
  onDemo?: () => void;
  // Lanes already staged on the strip. Setup steps are done, so the empty state gets out of the way.
  stagedCount?: number;
}

const ResultsDisplay: React.FC<ResultsDisplayProps> = ({ results, hideFailed = false, force, compact = false, onDemo, stagedCount = 0 }) => {
  // Memoize displayed results to avoid creating new array allocations on parent re-renders.
  const displayed = useMemo(
    () => (hideFailed ? results.filter((r) => !r.error) : results),
    [hideFailed, results]
  );

  if (results.length === 0) {
    return <LineupGuide stagedCount={stagedCount} onDemo={onDemo} />;
  }

  return (
    <div className="lane-grid">
      {displayed.map((result) => (
        <RaceLane
          key={result.id}
          providerName={result.providerName}
          modelName={result.modelName}
          responseText={result.responseText}
          metrics={result.metrics}
          isLoading={result.isLoading}
          error={result.error}
          laneColor={getProviderColor(result.providerName).solid}
          force={force}
          initialExpanded={!compact}
        />
      ))}
    </div>
  );
};

// Memoize ResultsDisplay to skip reconciliation of the results grid during high-frequency
// parent state updates (e.g. state changes in Home outside of results array updates).
export default React.memo(ResultsDisplay);
