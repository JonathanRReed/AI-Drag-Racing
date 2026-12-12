import ModelIdentifier from '../ModelIdentifier';
// components/main/StandingsTicker.tsx
//
// The always-visible, colorblind-safe, screen-reader-friendly "who leads now" list.
// Reads the same LaneBuffers as the pace chart on a throttled interval and re-orders
// rows with a FLIP transform animation (skipped under prefers-reduced-motion).
//
// Ranking is by cumulative characters streamed — the honest "furthest along right now".
// Finished lanes keep their final value and gain a finish flag.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LaneBuffer } from '../../utils/raceBuffers';
import { PaceLane } from './LivePaceChart';
import type { RaceMode } from '../sidebar/RaceSettings';
import { compareRaceMeasurements } from '../../utils/raceRanking';

interface StandingsTickerProps {
  lanes: PaceLane[];
  buffersRef: React.MutableRefObject<Record<string, LaneBuffer>>;
  running: boolean;
  mode: RaceMode;
  reducedMotion?: boolean;
}

interface Row {
  id: string;
  label: string;
  sublabel: string;
  color: string;
  chars: number;
  elapsedMs: number;
  done: boolean;
  errored: boolean;
  finalOutputTokens: number | null;
}

function compact(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}

function buildRows(
  lanes: PaceLane[],
  buffers: Record<string, LaneBuffer>,
  running: boolean,
  mode: RaceMode,
): Row[] {
  const rows: Row[] = lanes.map((lane) => {
    const b = buffers[lane.id];
    return {
      id: lane.id,
      label: lane.label,
      sublabel: lane.sublabel,
      color: lane.color,
      chars: b?.chars ?? 0,
      elapsedMs: lane.finishMs ?? b?.lastT ?? 0,
      done: b?.done ?? false,
      errored: b?.errored ?? false,
      finalOutputTokens: b?.finalOutputTokens ?? null,
    };
  });
  rows.sort((a, b) => {
    if (a.errored !== b.errored) return a.errored ? 1 : -1; // errors sink
    if (!running && mode !== 'time_limit') {
      if (a.done !== b.done) return a.done ? -1 : 1;
      if (a.done && b.done) return compareRaceMeasurements(mode, { totalMs: a.elapsedMs }, { totalMs: b.elapsedMs });
    }
    return compareRaceMeasurements('time_limit', { outputCharacters: a.chars }, { outputCharacters: b.chars });
  });
  return rows;
}

function rowsEqual(a: Row[], b: Row[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (
      ra.id !== rb.id ||
      ra.chars !== rb.chars ||
      ra.elapsedMs !== rb.elapsedMs ||
      ra.done !== rb.done ||
      ra.errored !== rb.errored ||
      ra.finalOutputTokens !== rb.finalOutputTokens ||
      ra.label !== rb.label ||
      ra.sublabel !== rb.sublabel ||
      ra.color !== rb.color
    ) {
      return false;
    }
  }
  return true;
}

const StandingsTicker: React.FC<StandingsTickerProps> = ({
  lanes,
  buffersRef,
  running,
  mode,
  reducedMotion = false,
}) => {
  const [rows, setRows] = useState<Row[]>(() => buildRows(lanes, buffersRef.current, running, mode));
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const prevTops = useRef<Map<string, number>>(new Map());
  const prevOrderKeyRef = useRef<string>('');

  // Sample the buffers on an interval (cheap, ~7/sec) while the race runs.
  useEffect(() => {
    const update = () => {
      const next = buildRows(lanes, buffersRef.current, running, mode);
      setRows((prev) => (rowsEqual(prev, next) ? prev : next));
    };
    update();
    if (!running) return;
    const id = window.setInterval(update, 150);
    return () => window.clearInterval(id);
  }, [running, lanes, buffersRef, mode]);

  const orderKey = rows.map((r) => r.id).join('\u0000');

  useLayoutEffect(() => {
    if (reducedMotion) {
      prevOrderKeyRef.current = orderKey;
      prevTops.current.clear();
      return;
    }
    // Skip forced layout reads when row order has not changed.
    if (prevOrderKeyRef.current === orderKey && prevTops.current.size === rows.length) {
      return;
    }
    const hadPrev = prevOrderKeyRef.current !== '';
    prevOrderKeyRef.current = orderKey;
    const newTops = new Map<string, number>();
    rowRefs.current.forEach((el, id) => newTops.set(id, el.getBoundingClientRect().top));
    if (hadPrev) {
      newTops.forEach((top, id) => {
        const prev = prevTops.current.get(id);
        const el = rowRefs.current.get(id);
        if (prev != null && el) {
          const dy = prev - top;
          if (Math.abs(dy) > 0.5) {
            el.style.willChange = 'transform';
            el.style.transition = 'none';
            el.style.transform = `translateY(${dy}px)`;
            requestAnimationFrame(() => {
              el.style.transition = 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)';
              el.style.transform = '';
              el.addEventListener(
                'transitionend',
                () => {
                  el.style.willChange = '';
                },
                { once: true }
              );
            });
          }
        }
      });
    }
    prevTops.current = newTops;
  }, [orderKey, rows.length, reducedMotion]);

  const leaderChars = rows.find((r) => !r.errored)?.chars ?? 0;
  const leaderElapsed = rows.find((r) => !r.errored && r.done)?.elapsedMs ?? 0;
  const rankByFinish = !running && mode !== 'time_limit';

  return (
    <div aria-live="off">
      <ol className="standings" reversed={false}>
        {rows.map((r, idx) => {
          const pos = idx + 1;
          const gap = leaderChars - r.chars;
          return (
            <li
              key={r.id}
              ref={(el) => {
                if (el) rowRefs.current.set(r.id, el);
                else rowRefs.current.delete(r.id);
              }}
              className="standings-row"
              data-errored={r.errored ? 'true' : 'false'}
              data-first={pos === 1 && !r.errored && (r.done || r.chars > 0) ? 'true' : 'false'}
              style={{ '--lane': r.color } as React.CSSProperties}
            >
              <span className="standings-pos">
                {r.errored ? <abbr title="Did not finish">DNF</abbr> : pos}
              </span>
              <span className="standings-who">
                <span className="standings-name">
                  {r.label}
                  {r.done && !r.errored && (
                    <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="finished">
                      <path d="M5 3v18h2v-7h12V3H5zm2 2h8v3H7V5zm0 5h10v2H7v-2z" />
                    </svg>
                  )}
                </span>
                <ModelIdentifier className="standings-model" value={r.sublabel} />
              </span>
              <span className="standings-value">
                <span>
                  {r.errored
                    ? 'DNF'
                    : rankByFinish && r.done
                      ? `${(r.elapsedMs / 1000).toFixed(2)} s`
                      : mode !== 'time_limit' && r.done && r.finalOutputTokens != null
                      ? `${compact(r.finalOutputTokens)} tok`
                      : `${compact(r.chars)} ch`}
                </span>
                <span>
                  {r.errored
                    ? ''
                    : !r.done && !r.chars ? 'Waiting'
                    : rankByFinish && r.done
                      ? pos === 1
                        ? 'fastest finish'
                        : `+${((r.elapsedMs - leaderElapsed) / 1000).toFixed(2)} s`
                      : pos === 1
                        ? 'most output'
                        : gap > 0
                          ? `-${compact(gap)} ch`
                          : 'level'}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {mode === 'time_limit' && <p className="standings-note">Output length: UTF-16 code units (JavaScript text.length), not tokens or visible characters. Ties keep lane order.</p>}
    </div>
  );
};

export default React.memo(StandingsTicker);
