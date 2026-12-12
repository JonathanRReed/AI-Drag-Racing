// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Home from '../pages/index';
import { click, key, mount } from './reactDom';

vi.mock('next/router', () => ({ useRouter: () => ({ pathname: '/', query: {}, replace: vi.fn() }) }));
vi.mock('next/head', () => ({ default: () => null }));
// These tests are about the tabs. A real Chart.js canvas leaks a detach observer
// from one test into the next under happy-dom, so the chart is a plain stand-in.
vi.mock('react-chartjs-2', () => ({ Bar: () => <div data-testid="chart" /> }));
let view: ReturnType<typeof mount>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No network in demo test'); }));
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  localStorage.clear(); sessionStorage.clear();
});
afterEach(() => {
  view?.unmount();
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  localStorage.clear(); sessionStorage.clear();
});

const button = (label: string) =>
  [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label)!;
const brokenControls = () =>
  [...view.container.querySelectorAll('[aria-controls]')]
    .map(el => el.getAttribute('aria-controls')!)
    .filter(id => !document.getElementById(id));

// Each tab, active or not, names a panel that is mounted.
const tabControls = () => (['results', 'charts'] as const).map(name => {
  const id = tab(name).getAttribute('aria-controls');
  return id && document.getElementById(id) ? id : null;
});
const stage = () => view.container.querySelector<HTMLElement>('section.stage')!;
const tab = (name: 'results' | 'charts') => view.container.querySelector<HTMLButtonElement>(`#race-tab-${name}`)!;
const panel = (name: 'results' | 'charts') => document.getElementById(`race-panel-${name}`);

// A keyless demo never enables Start, so wait on the demo button and the strip instead.
async function runDemo() {
  click(button('Run a demo race'));
  for (let elapsed = 0; elapsed < 30_000 && (button('Run a demo race').disabled || stage().dataset.race !== 'finished'); elapsed += 100) {
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  }
  expect(stage().dataset.race).toBe('finished');
  expect(button('Run a demo race').disabled).toBe(false);
}

it('provides words for blank lane measurements and hides the placeholder dots', async () => {
  await act(async () => { view = mount(<Home />); });
  const readings = stage().querySelectorAll('.timing-reading dd');
  expect(readings).toHaveLength(6);
  for (const reading of readings) {
    expect(reading.querySelector('.timing-blank')?.getAttribute('aria-hidden')).toBe('true');
    expect(reading.querySelector('.sr-only')?.textContent).toBe('No reading');
  }
});

it('races current small models, still marked as demo lanes', async () => {
  await act(async () => { view = mount(<Home />); });
  await runDemo();
  const rows = stage().querySelectorAll('.timing-board li');
  expect(rows).toHaveLength(4);
  expect(rows[0].querySelector('dd')?.textContent).toBe('190 ms');
  expect(rows[0].querySelectorAll('dd')[2].title).toContain('estimated');
  expect(stage().querySelector('.stage-status')?.textContent).toContain('Simulated demo');
  expect(stage().querySelector('.race-clock-digits')?.textContent).toBe(
    rows[3].querySelectorAll('dd')[1].textContent?.replace(' s', '')
  );
  expect(view.container.querySelector('details.race-slip')?.hasAttribute('open')).toBe(false);
  const text = view.container.textContent ?? '';
  for (const label of ['qwen-3.8-27b · demo', 'gpt-oss-20b · demo', 'gpt-6-luna · demo', 'claude-haiku-5-5 · demo']) {
    expect(text).toContain(label);
  }
  for (const old of ['llama-3.1-8b', 'llama-3.3-70b', 'gpt-4o-mini', 'claude-haiku ·']) expect(text).not.toContain(old);
  expect(fetch).not.toHaveBeenCalled();
});

it('points every tab at a panel that exists, before and after a race and on either tab', async () => {
  const panels = ['race-panel-results', 'race-panel-charts'];
  await act(async () => { view = mount(<Home />); });
  expect(brokenControls()).toEqual([]);
  expect(tabControls()).toEqual(panels);
  await runDemo();
  expect(brokenControls()).toEqual([]);
  expect(tabControls()).toEqual(panels);
  click(button('Charts'));
  expect(brokenControls()).toEqual([]);
  expect(tabControls()).toEqual(panels);
  click(button('Responses'));
  expect(brokenControls()).toEqual([]);
  expect(tabControls()).toEqual(panels);
});

it('moves between the tabs with the arrow keys, with one tab stop', async () => {
  await act(async () => { view = mount(<Home />); });
  expect(tab('results').tabIndex).toBe(0);
  key(tab('results'), 'ArrowRight');
  expect(tab('results').getAttribute('aria-selected')).toBe('true');
  await runDemo();
  tab('results').focus();
  key(tab('results'), 'ArrowRight');
  expect(tab('charts').getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(tab('charts'));
  expect([tab('results').tabIndex, tab('charts').tabIndex]).toEqual([-1, 0]);
  key(tab('charts'), 'ArrowRight');
  expect(tab('results').getAttribute('aria-selected')).toBe('true');
  key(tab('results'), 'ArrowLeft');
  expect(tab('charts').getAttribute('aria-selected')).toBe('true');
  key(tab('charts'), 'ArrowLeft');
  expect(document.activeElement).toBe(tab('results'));
  expect([tab('results').tabIndex, tab('charts').tabIndex]).toEqual([0, -1]);
});

it('returns to Responses on reset from Charts, with focus, and the next race opens on Responses', async () => {
  await act(async () => { view = mount(<Home />); });
  await runDemo();
  click(button('Charts'));
  // Keyboard activation of a focused button is a click on it.
  button('Reset').focus();
  click(button('Reset'));
  expect(button('Reset')).toBeUndefined();
  expect(document.activeElement).toBe(tab('results'));
  expect(tab('results').getAttribute('aria-selected')).toBe('true');
  expect(tab('charts').disabled).toBe(true);
  expect(panel('results')?.hidden).toBe(false);
  expect(brokenControls()).toEqual([]);
  await runDemo();
  expect(tab('results').getAttribute('aria-selected')).toBe('true');
  expect(panel('results')?.hidden).toBe(false);
  expect(panel('charts')?.hidden).toBe(true);
});
