// components/main/LivePaceChart.tsx
//
// THE headline visualization. A hand-rolled SVG pace chart driven by one
// requestAnimationFrame loop that reads mutable LaneBuffers from a ref — it never
// triggers a React re-render while the race runs.
//
// Encoding (both axes are real measured quantities — never two conflicting "ahead"s):
//   X = elapsed seconds since the shared "Go!"  (so a slow-to-respond model's line
//       literally starts further right — TTFT becomes geometry, no label needed)
//   Y = cumulative characters streamed          (slope = throughput, height = volume)
//
// On finish the loop stops and the last frame is left frozen (a faithful record of the
// client-observed stream), ready to be screenshotted / exported.

import React, { useEffect, useRef } from 'react';
import { applyPaceFilter } from '../../utils/paceSvg';
import { applyRaceStyle } from '../../utils/raceDom';
import { LaneBuffer, LaneSample, decimate, recentCharsPerSec } from '../../utils/raceBuffers';

export interface PaceLane {
  id: string;
  label: string; // provider display name
  sublabel: string; // model name
  color: string; // provider solid color
  finishMs?: number | null; // browser completion can arrive after the last text chunk
}

interface LivePaceChartProps {
  lanes: PaceLane[];
  buffersRef: React.MutableRefObject<Record<string, LaneBuffer>>;
  goTimeRef: React.MutableRefObject<number>;
  running: boolean;
  reducedMotion?: boolean;
  normalize?: boolean;
}

const VB_W = 1000;
const VB_H = 440;
const PAD = { l: 22, r: 116, t: 16, b: 30 };
const PLOT_W = VB_W - PAD.l - PAD.r;
const PLOT_H = VB_H - PAD.t - PAD.b;

function compact(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}


const attrCache = new WeakMap<Element, Record<string, string>>();
const textCache = new WeakMap<Element, string>();

function setSvgAttr(el: Element, attr: string, value: string): void {
  let map = attrCache.get(el);
  if (!map) {
    map = {};
    attrCache.set(el, map);
  }
  if (map[attr] === value) return;
  if (el.getAttribute(attr) !== value) el.setAttribute(attr, value);
  map[attr] = value;
}

function setSvgText(el: Element, value: string): void {
  if (textCache.get(el) === value) return;
  if (el.textContent !== value) el.textContent = value;
  textCache.set(el, value);
}

function computeChartBounds(
  ls: PaceLane[],
  buffers: Record<string, LaneBuffer>,
  running: boolean,
  goTime: number,
  nowReal: number,
  useNorm: boolean
) {
  let maxLastT = 0;
  let anyData = false;
  let globalMaxChars = 1;
  let leaderId: string | null = null;
  let leaderMax = -1;

  for (const lane of ls) {
    const b = buffers[lane.id];
    if (!b) continue;
    if (b.samples.length) anyData = true;
    if (b.lastT > maxLastT) maxLastT = b.lastT;
    if (!b.errored) {
      if (b.chars > globalMaxChars) globalMaxChars = b.chars;
      if (b.chars > leaderMax) {
        leaderMax = b.chars;
        leaderId = lane.id;
      }
    }
  }

  const showFlags = ls.length <= 8;
  const liveT = running ? nowReal - goTime : maxLastT;
  const xMax = Math.max(liveT, maxLastT, 1000) * 1.04;
  const yDenom = Math.max(globalMaxChars * 1.08, 1);

  return { anyData, xMax, yDenom, leaderId, liveT, showFlags, useNorm };
}


function updateLaneSVG(
  lane: PaceLane,
  b: LaneBuffer | undefined,
  path: SVGPathElement | null,
  head: SVGCircleElement | null,
  flag: SVGTextElement | null,
  isLeader: boolean,
  showFlags: boolean,
  refreshFlagText: boolean,
  xScale: number,
  yDenom: number,
  yScale: number,
  outBuffer: LaneSample[],
  pathParts: string[]
) {
  if (!b || !path) return;

  if (b.samples.length === 0) {
    setSvgAttr(path, 'd', '');
    if (head) setSvgAttr(head, 'opacity', '0');
    if (flag) setSvgAttr(flag, 'opacity', '0');
    return;
  }

  // Reuse outBuffer and pathParts to avoid per-frame allocations at 60Hz.
  const pts = decimate(b.samples, 180, outBuffer);
  const len = pts.length;
  const baseBottom = PAD.t + PLOT_H;
  pathParts.length = 0;
  if (len > 0) {
    const p0 = pts[0];
    const px0 = Math.round((PAD.l + p0.t * xScale) * 10) / 10;
    const py0 = Math.round((baseBottom - (p0.chars < yDenom ? p0.chars : yDenom) * yScale) * 10) / 10;
    pathParts.push(`M${px0},${py0}`);
    for (let i = 1; i < len; i++) {
      const pt = pts[i];
      const px = Math.round((PAD.l + pt.t * xScale) * 10) / 10;
      const py = Math.round((baseBottom - (pt.chars < yDenom ? pt.chars : yDenom) * yScale) * 10) / 10;
      pathParts.push(`L${px},${py}`);
    }
  }
  const pathD = pathParts.join('');

  setSvgAttr(path, 'd', pathD);
  setSvgAttr(path, 'stroke-width', isLeader ? '3' : '2');
  setSvgAttr(path, 'opacity', b.errored ? '0.28' : '1');

  const expectedFilter = isLeader && !b.errored ? `drop-shadow(0 0 6px ${lane.color}aa)` : 'none';
  applyPaceFilter(path, expectedFilter);

  const last = pts[pts.length - 1];
  const hx = PAD.l + last.t * xScale;
  const hy = baseBottom - (last.chars < yDenom ? last.chars : yDenom) * yScale;
  const hxStr = hx.toFixed(1);
  const hyStr = hy.toFixed(1);

  if (head) {
    setSvgAttr(head, 'cx', hxStr);
    setSvgAttr(head, 'cy', hyStr);
    setSvgAttr(head, 'r', b.done ? '4.5' : isLeader ? '4' : '3');
    setSvgAttr(head, 'opacity', b.errored ? '0.3' : '1');
  }

  if (flag) {
    if (!showFlags) {
      setSvgAttr(flag, 'opacity', '0');
    } else {
      const fy = Math.max(PAD.t + 8, Math.min(hy, PAD.t + PLOT_H - 4));
      const nearEdge = hx > PAD.l + PLOT_W - 70;
      const textAnchor = nearEdge ? 'end' : 'start';
      const fxStr = (nearEdge ? hx - 7 : hx + 8).toFixed(1);
      const fyStr = (fy + 3.5).toFixed(1);
      const flagOpacity = b.errored ? '0.4' : '1';

      setSvgAttr(flag, 'text-anchor', textAnchor);
      setSvgAttr(flag, 'x', fxStr);
      setSvgAttr(flag, 'y', fyStr);
      setSvgAttr(flag, 'opacity', flagOpacity);

      if (b.errored) {
        setSvgText(flag, 'error');
      } else if (b.done) {
        setSvgText(
          flag,
          b.finalOutputTokens != null ? `${compact(b.finalOutputTokens)} tok` : `${compact(b.chars)} ch`
        );
      } else if (refreshFlagText || !textCache.has(flag)) {
        const cps = recentCharsPerSec(b);
        setSvgText(flag, `${compact(b.chars)} · ${compact(cps)}/s`);
      }
    }
  }
}

const LivePaceChart: React.FC<LivePaceChartProps> = ({
  lanes,
  buffersRef,
  goTimeRef,
  running,
  reducedMotion = false,
  normalize = false,
}) => {
  const pathEls = useRef<Record<string, SVGPathElement | null>>({});
  const headEls = useRef<Record<string, SVGCircleElement | null>>({});
  const flagEls = useRef<Record<string, SVGTextElement | null>>({});
  const cursorEl = useRef<SVGLineElement | null>(null);
  const xLabelEl = useRef<SVGTSpanElement | null>(null);
  const yLabelEl = useRef<SVGTSpanElement | null>(null);
  const emptyEl = useRef<SVGTextElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDrawRef = useRef<number>(0);
  // Each SVG path consumes the samples synchronously, so all lanes can share scratch arrays.
  const decimateBufferRef = useRef<LaneSample[]>([]);
  const pathPartsRef = useRef<string[]>([]);

  // Keep a stable reference to lanes for the rAF loop without re-subscribing each render.
  const lanesRef = useRef(lanes);
  lanesRef.current = lanes;
  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;

  useEffect(() => {
    let lastFlagTextT = -Infinity;
    const draw = (nowReal: number) => {
      const buffers = buffersRef.current;
      const ls = lanesRef.current;
      const refreshFlagText = !running || nowReal - lastFlagTextT >= 100;
      if (refreshFlagText) lastFlagTextT = nowReal;

      const { anyData, xMax, yDenom, leaderId, liveT, showFlags } = computeChartBounds(
        ls,
        buffers,
        running,
        goTimeRef.current,
        nowReal,
        normalizeRef.current
      );

      const xScale = PLOT_W / xMax;
      const yScale = PLOT_H / yDenom;

      if (emptyEl.current) {
        const emptyOpacity = anyData ? '0' : '1';
        applyRaceStyle(emptyEl.current.style, 'opacity', emptyOpacity);
      }

      for (const lane of ls) {
        updateLaneSVG(
          lane,
          buffers[lane.id],
          pathEls.current[lane.id],
          headEls.current[lane.id],
          flagEls.current[lane.id],
          lane.id === leaderId,
          showFlags,
          refreshFlagText,
          xScale,
          yDenom,
          yScale,
          decimateBufferRef.current,
          pathPartsRef.current
        );
      }

      // Do not retain samples from removed lanes or previous races between draws.
      decimateBufferRef.current.length = 0;
      pathPartsRef.current.length = 0;

      if (cursorEl.current) {
        if (running && !reducedMotion && anyData) {
          const cxStr = (PAD.l + liveT * xScale).toFixed(1);
          setSvgAttr(cursorEl.current, 'x1', cxStr);
          setSvgAttr(cursorEl.current, 'x2', cxStr);
          setSvgAttr(cursorEl.current, 'opacity', '0.5');
        } else {
          setSvgAttr(cursorEl.current, 'opacity', '0');
        }
      }
      if (xLabelEl.current) {
        setSvgText(xLabelEl.current, `${(xMax / 1000).toFixed(1)}s`);
      }
      if (yLabelEl.current) {
        setSvgText(yLabelEl.current, normalizeRef.current ? '% of most output' : `${compact(yDenom)} chars`);
      }
    };

    let stopped = false;
    const loop = () => {
      if (stopped) return;
      const now = performance.now();
      // Under reduced motion, cap redraws to ~8fps (no smooth sweep).
      const minGap = reducedMotion ? 120 : 0;
      if (now - lastDrawRef.current >= minGap) {
        lastDrawRef.current = now;
        draw(now);
      }
      rafRef.current = requestAnimationFrame(loop);
    };

    if (running) {
      rafRef.current = requestAnimationFrame(loop);
    } else {
      draw(performance.now());
    }

    return () => {
      stopped = true;
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [running, reducedMotion, normalize, buffersRef, goTimeRef]);

  const gridYs = [0.25, 0.5, 0.75].map((f) => PAD.t + PLOT_H - f * PLOT_H);

  return (
    <svg
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      width="100%"
      className="block"
      style={{ minHeight: 220, maxHeight: 460, contain: 'layout style paint', textRendering: 'optimizeSpeed' }}
      role="img"
      aria-label="Live pace chart: cumulative characters streamed over elapsed time for each model. The accessible standings list below carries the same information as text."
      preserveAspectRatio="xMidYMid meet"
    >
      <line
        x1={PAD.l}
        y1={PAD.t + PLOT_H}
        x2={PAD.l + PLOT_W}
        y2={PAD.t + PLOT_H}
        stroke="var(--line-1)"
        strokeWidth={1}
      />
      <line
        x1={PAD.l}
        y1={PAD.t}
        x2={PAD.l}
        y2={PAD.t + PLOT_H}
        stroke="var(--line-0)"
        strokeWidth={1}
      />
      {gridYs.map((gy, i) => (
        <line
          key={i}
          x1={PAD.l}
          y1={gy}
          x2={PAD.l + PLOT_W}
          y2={gy}
          stroke="var(--line-0)"
          strokeWidth={1}
        />
      ))}

      <text x={PAD.l} y={PAD.t - 4} fill="var(--ink-2)" fontSize={11} fontFamily="inherit">
        <tspan ref={yLabelEl}>chars</tspan>
      </text>
      <text
        x={PAD.l + PLOT_W}
        y={PAD.t + PLOT_H + 20}
        fill="var(--ink-2)"
        fontSize={11}
        textAnchor="end"
        fontFamily="inherit"
      >
        <tspan ref={xLabelEl}>0s</tspan>
      </text>
      <text
        x={PAD.l}
        y={PAD.t + PLOT_H + 20}
        fill="var(--ink-2)"
        fontSize={11}
        fontFamily="inherit"
      >
        0s · launch
      </text>

      <line
        ref={cursorEl}
        x1={PAD.l}
        y1={PAD.t}
        x2={PAD.l}
        y2={PAD.t + PLOT_H}
        stroke="var(--ink-2)"
        strokeWidth={1}
        strokeDasharray="3 4"
        opacity={0}
      />

      {lanes.map((lane) => (
        <g key={lane.id}>
          <path
            ref={(el) => {
              pathEls.current[lane.id] = el;
            }}
            fill="none"
            stroke={lane.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            d=""
          />
          <circle
            ref={(el) => {
              headEls.current[lane.id] = el;
            }}
            r={3}
            fill={lane.color}
            opacity={0}
          />
          <text
            ref={(el) => {
              flagEls.current[lane.id] = el;
            }}
            fontSize={11.5}
            fontFamily="inherit"
            fill={lane.color}
            opacity={0}
          />
        </g>
      ))}

      <text
        ref={emptyEl}
        x={PAD.l + PLOT_W / 2}
        y={PAD.t + PLOT_H / 2}
        fill="var(--ink-2)"
        fontSize={13}
        textAnchor="middle"
        fontFamily="inherit"
      >
        Waiting for the first token…
      </text>
    </svg>
  );
};

export default React.memo(LivePaceChart);
