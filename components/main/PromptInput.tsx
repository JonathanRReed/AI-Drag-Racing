import React, { useEffect, useId, useMemo, useRef } from 'react';
import type { ModelSettings } from '../sidebar/RaceSettings';
import { measurePromptCharacters } from '../../utils/promptCharacters';

interface PromptInputProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  onSubmit: () => void;
  isLoading: boolean;
  isCountingDown?: boolean;
  disabled?: boolean;
  settings?: ModelSettings;
}

const PromptInput: React.FC<PromptInputProps> = ({
  prompt,
  onPromptChange,
  onSubmit,
  isLoading,
  isCountingDown = false,
  disabled,
  settings,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const feedbackId = useId();
  const [counterReady, setCounterReady] = React.useState(false);
  useEffect(() => setCounterReady(true), []);
  const counter = useMemo(() => measurePromptCharacters(prompt), [prompt]);
  const prevPromptMetaRef = useRef({ len: 0, lines: 1 });
  const lastHeightRef = useRef<number | null>(null);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) {
      return;
    }
    const prev = prevPromptMetaRef.current;
    const lines = prompt.includes('\n') ? prompt.split('\n').length : 1;
    prevPromptMetaRef.current = { len: prompt.length, lines };

    if (!prompt) {
      if (lastHeightRef.current !== null) {
        element.style.height = '';
        lastHeightRef.current = null;
      }
      return;
    }

    const shrinking = prompt.length < prev.len || lines < prev.lines;
    // When growing and already capped at max height, no resize is needed.
    if (!shrinking && lastHeightRef.current === 120) return;

    if (shrinking && lastHeightRef.current !== null) {
      element.style.height = 'auto';
    }

    const scrollHeight = element.scrollHeight;
    const nextHeight = Math.min(scrollHeight, 120);
    if (nextHeight <= 0) return;

    if (lastHeightRef.current === null) {
      // Avoid forcing an inline height when single-line natural height already fits.
      if (scrollHeight > element.clientHeight) {
        element.style.height = `${nextHeight}px`;
        lastHeightRef.current = nextHeight;
      }
    } else if (shrinking || nextHeight !== lastHeightRef.current) {
      element.style.height = `${nextHeight}px`;
      lastHeightRef.current = nextHeight;
    }
  }, [prompt]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!document.querySelector('[role="dialog"]') && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        textareaRef.current?.focus();
        textareaRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const isBusy = isLoading || isCountingDown;
  const canSubmit = !disabled && !isBusy && prompt.trim().length > 0;

  const buttonTitle = isCountingDown
    ? 'Countdown in progress'
    : isLoading
      ? 'Race in progress'
      : !prompt.trim()
        ? disabled ? 'Enter a prompt and select a model from an enabled provider with an API key' : 'Enter a prompt to start'
        : disabled
          ? 'Select a model from an enabled provider with an API key'
          : 'Start race with prompt';

  return (
    <div className="prompt-card">
      <div className="prompt-head">
        <label htmlFor="prompt-input" className="eco-label">
          Prompt
        </label>
        <div className="prompt-tools">
          {prompt.length > 0 && !isBusy && (
            <button
              type="button"
              onClick={() => onPromptChange('')}
              aria-label="Clear prompt text"
              title="Clear prompt (Esc)"
              className="prompt-clear"
            >
              Clear
            </button>
          )}
          {counterReady && prompt.length > 0 && (
            <span className="prompt-count" aria-label={counter.label}>
              {counter.count.toLocaleString()} {counter.shortUnit}{counter.count === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>
      <textarea
        id="prompt-input"
        ref={textareaRef}
        value={prompt}
        onChange={(event) => onPromptChange(event.target.value)}
        onKeyDown={(event) => {
          // IME confirmation/cancellation belongs to text entry, not race shortcuts.
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (canSubmit) onSubmit();
          } else if (event.key === 'Escape' && prompt.length > 0 && !isBusy) {
            onPromptChange('');
          }
        }}
        className="prompt-textarea scrollbar-none"
        placeholder="Write a prompt. Shift+Enter adds a line."
        aria-label="Enter prompt"
        aria-describedby="prompt-hint"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        data-form-type="other"
        data-lpignore="true"
        data-1p-ignore="true"
        enterKeyHint="go"
        dir="auto"
      />
      <div className="prompt-row">
        <div>
          {settings && (
            <div className="prompt-settings">
              <span>Temperature <b>{settings.temperature.toFixed(1)}</b></span>
              <span>Max tokens <b>{settings.maxTokens}</b></span>
              <span>Top p <b>{settings.topP.toFixed(1)}</b></span>
            </div>
          )}
          {!canSubmit && (
            <p id={feedbackId} className="prompt-feedback">
              {buttonTitle}
            </p>
          )}
          <span id="prompt-hint" className={canSubmit ? 'prompt-hint' : 'sr-only'}>Enter starts race. Shift+Enter adds line.</span>
        </div>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!canSubmit}
          aria-label="Start Race"
          aria-describedby={!canSubmit ? feedbackId : undefined}
          aria-busy={isBusy || undefined}
          title={buttonTitle}
          className="race-start-button"
        >
          {isBusy ? (
            <svg viewBox="0 0 24 24" className="animate-spin motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9" opacity="0.25" />
              <path d="M12 3a9 9 0 0 1 9 9" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
              <path d="M5 3l14 9-14 9V3z" />
            </svg>
          )}
          <span>Start</span>
        </button>
      </div>
    </div>
  );
};

export default React.memo(PromptInput);
