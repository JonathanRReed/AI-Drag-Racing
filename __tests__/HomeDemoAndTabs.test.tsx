// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Home from '../pages/index';
import { click, mount } from './reactDom';

vi.mock('next/router', () => ({ useRouter: () => ({ pathname: '/', query: {}, replace: vi.fn() }) }));
vi.mock('next/head', () => ({ default: () => null }));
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

async function runDemo() {
  click(button('Run a demo race'));
  await act(async () => { await vi.advanceTimersByTimeAsync(2400); });
  for (let elapsed = 0; elapsed < 10_000 && view.container.querySelector('button[aria-label="Start Race"]')?.hasAttribute('disabled'); elapsed += 100) {
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  }
}

it('races current small models, still marked as demo lanes', async () => {
  await act(async () => { view = mount(<Home />); });
  await runDemo();
  const text = view.container.textContent ?? '';
  for (const label of ['qwen-3.8-27b · demo', 'gpt-oss-20b · demo', 'gpt-6-luna · demo', 'claude-haiku-5-5 · demo']) {
    expect(text).toContain(label);
  }
  for (const old of ['llama-3.1-8b', 'llama-3.3-70b', 'gpt-4o-mini', 'claude-haiku ·']) expect(text).not.toContain(old);
  expect(fetch).not.toHaveBeenCalled();
});

it('points every tab at a panel that exists, before and after a race and on either tab', async () => {
  await act(async () => { view = mount(<Home />); });
  expect(brokenControls()).toEqual([]);
  await runDemo();
  expect(brokenControls()).toEqual([]);
  click(button('Charts'));
  expect(document.getElementById('race-panel-charts')).not.toBeNull();
  expect(brokenControls()).toEqual([]);
  expect(view.container.querySelector('#race-tab-charts')?.getAttribute('aria-controls')).toBe('race-panel-charts');
  click(button('Responses'));
  expect(document.getElementById('race-panel-results')).not.toBeNull();
  expect(brokenControls()).toEqual([]);
  expect(view.container.querySelector('#race-tab-results')?.getAttribute('aria-controls')).toBe('race-panel-results');
});
