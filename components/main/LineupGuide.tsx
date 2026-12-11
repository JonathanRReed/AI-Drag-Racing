import React from 'react';
import GlassCard from '../layout/GlassCard';

export interface LineupGuideProps {
  stagedCount?: number;
  onDemo?: () => void;
}

const STEPS = [
  { n: 1, text: 'Open Racers in the left sidebar, or tap the Racers button on mobile.' },
  { n: 2, text: 'Paste an API key for a provider. It stays in this tab only.' },
  { n: 3, text: 'Pick one or more models to put them on the track.' },
  { n: 4, text: 'Hit Start race to watch them stream side by side.' },
];

const LineupGuide: React.FC<LineupGuideProps> = ({ stagedCount = 0, onDemo }) => {
  if (stagedCount > 0) {
    return (
      <p className="lineup-ready">
        <strong>{stagedCount} {stagedCount === 1 ? 'lane is' : 'lanes are'} staged.</strong> Hit Start race, or press
        Enter in the prompt box. Each model&apos;s reply will stream in right here.
      </p>
    );
  }

  return (
    <GlassCard className="lineup" hover={false} spotlight={false}>
      <div className="lineup-copy">
        <h2>Line up your racers</h2>
        <p>
          Add a provider in the Racers panel, pick your models, and start a race. Your keys stay in this tab and
          only go to the providers you choose.
        </p>
        {onDemo && (
          <p className="lineup-demo">
            <button type="button" onClick={onDemo} className="btn-secondary">
              Watch a demo race
            </button>
            <span>Simulated, no API key.</span>
          </p>
        )}
      </div>
      <ol className="lineup-steps">
        {STEPS.map((s) => (
          <li key={s.n}>
            <span aria-hidden="true">{s.n}</span>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
    </GlassCard>
  );
};

export default React.memo(LineupGuide);
