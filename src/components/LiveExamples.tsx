import { useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { Snapshot } from '../api';
import { EXAMPLE_PARAM, LIVE_EXAMPLES, loadGuideClosed, repositoryUrl, saveGuideClosed } from '../examples';
import type { LiveExample } from '../examples';
import { networkLabel } from '../networkLabel';
import { NetworkBadge } from './NetworkBadge';
import { Time } from './Time';

// The real examples, offered in the sample note. Nothing is requested until a button is used.
export function ExampleChoices({ onLoad }: { onLoad: (source: string) => void }) {
  return (
    <div className="mt-3">
      <p className="text-xs text-accent/80 leading-relaxed">Or open real measurements from a public project:</p>
      <ul className="mt-2 space-y-2" aria-label="Real examples">
        {LIVE_EXAMPLES.map(example => (
          <li key={example.id} className="text-xs text-accent/80 leading-relaxed">
            <button type="button" onClick={() => onLoad(example.source)} className="glass-button px-3 py-2 text-xs uppercase mr-2">
              Load {example.title}
            </button>
            <span>{example.summary}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Shown while an example is open: what it is, that it is real, when and where it was measured, and
// a guide to what to look at that the reader can close.
export function ExamplePanel({ example, latestSnapshot, onBack }: { example: LiveExample; latestSnapshot: Snapshot; onBack: () => void }) {
  const [guideClosed, setGuideClosed] = useState(loadGuideClosed);
  const closeGuide = (closed: boolean) => {
    setGuideClosed(closed);
    saveGuideClosed(closed);
  };
  const link = `${window.location.origin}${window.location.pathname}?${EXAMPLE_PARAM}=${example.id}`;
  return (
    <div role="note" aria-label="Real example" className="glass-panel p-6 mb-8 border border-accent/40">
      <h2 className="text-sm font-bold text-accent tracking-widest uppercase mb-1">Real example: {example.title}</h2>
      <p className="text-xs text-accent/80 leading-relaxed">
        Real measurements, not sample data, from the public repository{' '}
        <a href={repositoryUrl(example)} target="_blank" rel="noopener noreferrer" className="underline text-ink break-all">
          {example.repository}<ExternalLink className="w-3 h-3 inline ml-1" aria-hidden="true" />
        </a>.
      </p>
      <p className="text-xs text-accent/80 leading-relaxed mt-1">{example.summary}</p>
      <p className="text-xs text-accent/80 mt-2 flex flex-wrap items-center gap-2">
        <span>Latest snapshot measured <Time value={latestSnapshot.generated_at} /> on</span>
        <NetworkBadge label={networkLabel(latestSnapshot)} />
      </p>
      {guideClosed ? (
        <button type="button" onClick={() => closeGuide(false)} className="mt-3 text-xs text-accent underline">What to look at</button>
      ) : (
        <div className="mt-3 border-t border-accent/20 pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-accent uppercase tracking-widest">What to look at</h3>
            <button type="button" onClick={() => closeGuide(true)} aria-label="Close the guide" className="p-1 text-accent/60 hover:text-ink">
              <X className="w-4 h-4" />
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-accent/80 leading-relaxed list-disc pl-4">
            {example.guide.map(line => <li key={line}>{line}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        <button type="button" onClick={onBack} className="glass-button px-3 py-2 text-xs uppercase">Back to sample data</button>
        <span className="text-accent/60 break-all">Link to this example: <span className="text-ink">{link}</span></span>
      </div>
    </div>
  );
}
