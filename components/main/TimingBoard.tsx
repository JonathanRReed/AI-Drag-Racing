import React, { useEffect, useState } from 'react';
import ModelIdentifier from '../ModelIdentifier';
import type { ResultState } from './ResultsDisplay';
import type { PaceLane } from './LivePaceChart';
import type { LaneBuffer } from '../../utils/raceBuffers';
import type { RaceMode } from '../../utils/raceReceipts';
import { getOutputThroughput } from '../../utils/outputThroughput';
import { selectRaceLeader } from '../../utils/raceRanking';

interface TimingProps {
  lanes: PaceLane[];
  results: ResultState[];
  buffersRef: React.RefObject<Record<string, LaneBuffer>>;
  mode: RaceMode;
  raceState: 'idle' | 'countingDown' | 'racing' | 'finished';
  onSetup: () => void;
}

// Read once when the first batch reaches React. The receipt takes over at finish.
function FirstToken({ id, buffersRef }: Pick<TimingProps, 'buffersRef'> & { id: string }) {
  const [elapsed, setElapsed] = useState<number | null>(null);
  useEffect(() => setElapsed(buffersRef.current[id]?.firstTokenT ?? null), [buffersRef, id]);
  return <>{duration(elapsed)}</>;
}

function duration(ms?: number | null) {
  if (ms == null) return null;
  return ms < 1000 ? <>{Math.round(ms)}<small> ms</small></> : <>{(ms / 1000).toFixed(2)}<small> s</small></>;
}

function Reading({ label, children, detail }: { label: string; children?: React.ReactNode; detail?: string }) {
  return (
    <div className="timing-reading">
      <dt>{label}</dt>
      <dd title={detail}>
        {children ?? (
          <>
            <span className="timing-blank" aria-hidden="true">···</span>
            <span className="sr-only">No reading</span>
          </>
        )}
        {detail && <span className="sr-only">{detail}</span>}
      </dd>
    </div>
  );
}

function laneStatus(result: ResultState | undefined, state: TimingProps['raceState'], mode: RaceMode, winner: boolean) {
  if (result?.error) return 'Failed';
  if (winner) return mode === 'time_limit' ? 'Most output' : 'First finish';
  if (result?.browserTiming) return 'Finished';
  if (state === 'racing') return result?.responseText ? 'Streaming' : 'Waiting for first token';
  return state === 'finished' ? 'No timing' : 'Ready';
}

function TimingBoard({ lanes, results, buffersRef, mode, raceState, onSetup }: TimingProps) {
  const finished = raceState === 'finished';
  const completed = finished ? results.filter(r => !r.error && r.browserTiming?.totalMs != null) : [];
  const { leader } = selectRaceLeader(mode, completed, r => ({
    totalMs: r.browserTiming?.totalMs, outputCharacters: r.responseText.length,
  }));
  const longest = completed.reduce((ms, r) => Math.max(ms, r.browserTiming?.totalMs ?? 0), 0);

  return (
    <div className="timing-board" data-mode={mode} data-empty={lanes.length === 0}>
      <div className="timing-head" aria-hidden={lanes.length > 0}>
        <span>Lane / Model</span><span title="Time to first token (TTFT)">First token</span><span>Completion</span><span>Tokens/s</span>
      </div>
      <ol aria-label="Lane timings">
        {(lanes.length ? lanes : [null, null]).map((lane, index) => {
          const result = results[index];
          const timing = result?.browserTiming;
          const rate = getOutputThroughput(result?.metrics);
          const estimated = result?.metrics?.tokenCountSource === 'estimated';
          const winner = leader != null && result === leader;
          const status = laneStatus(result, raceState, mode, winner);
          return (
            <li key={lane?.id ?? index} data-winner={winner} data-failed={!!result?.error}
              style={{ '--lane': lane?.color } as React.CSSProperties}>
              <div className="timing-model">
                <span className="timing-number"><span className="sr-only">Lane </span>{String(index + 1).padStart(2, '0')}</span>
                {lane ? (
                  <div>
                    <ModelIdentifier value={lane.sublabel} />
                    <div className="timing-provider">
                      {lane.label} <strong>{status}</strong>
                      {mode === 'time_limit' && result && !result.error && (
                        <div>{result.responseText.length} UTF-16 code units</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={onSetup} aria-label="Choose models in Providers">
                    <span aria-hidden="true">+</span> Choose model
                  </button>
                )}
              </div>
              <dl>
                <Reading label="First token">
                  {timing ? duration(timing.ttftMs) ?? <small>N/A</small>
                    : result?.responseText ? <FirstToken id={result.id} buffersRef={buffersRef} /> : null}
                </Reading>
                <Reading label="Completion">{duration(timing?.totalMs)}</Reading>
                <Reading label="Tokens/s" detail={timing ? rate.detail : undefined}>
                  {rate.value == null ? timing ? <small>N/A</small> : null : <>{estimated && <small>≈</small>}{rate.value.toFixed(1)}</>}
                </Reading>
              </dl>
              {result?.error && <p className="timing-error">{result.error}</p>}
              {longest > 0 && timing?.totalMs != null && (
                <div className="timing-split" aria-hidden="true">
                  <span style={{ width: `${100 * timing.totalMs / longest}%` }}>
                    {timing.ttftMs != null && timing.totalMs > 0 && <i style={{ width: `${100 * timing.ttftMs / timing.totalMs}%` }} />}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {finished && completed.length > 0 && (
        <div className="timing-key">
          <span>Browser time</span><span>First token</span><span>Remaining time</span>
          {completed.some(r => r.metrics?.tokenCountSource === 'estimated') && <span>≈ Estimated rate</span>}
        </div>
      )}
    </div>
  );
}

// Skip re-rendering on streamed text commits when only responseText grew in non-time-limit modes.
function timingPropsEqual(prev: TimingProps, next: TimingProps): boolean {
  if (
    prev.lanes !== next.lanes ||
    prev.buffersRef !== next.buffersRef ||
    prev.mode !== next.mode ||
    prev.raceState !== next.raceState ||
    prev.onSetup !== next.onSetup
  ) {
    return false;
  }
  if (prev.results === next.results) return true;
  if (prev.results.length !== next.results.length) return false;
  const trackLength = next.mode === 'time_limit';
  for (let i = 0; i < prev.results.length; i++) {
    const a = prev.results[i];
    const b = next.results[i];
    if (a === b) continue;
    if (
      a.id !== b.id ||
      a.error !== b.error ||
      a.browserTiming !== b.browserTiming ||
      a.metrics !== b.metrics ||
      Boolean(a.responseText) !== Boolean(b.responseText) ||
      (trackLength && a.responseText.length !== b.responseText.length)
    ) {
      return false;
    }
  }
  return true;
}

export default React.memo(TimingBoard, timingPropsEqual);
