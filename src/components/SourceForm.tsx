import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { FolderOpen, RefreshCw, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { sourceHint } from '../sourceHint';

interface SourceFormProps {
  // The source the page opened with, '' for the sample data.
  initialUrl: string;
  // Returns the address that is loaded; a page link is shown as the file address it became (#100).
  onApply: (url: string) => string | void;
  // Sources that loaded before, newest first; offered as a list when the field has focus.
  recentSources: string[];
  onRemoveRecent: (url: string) => void;
  onClearRecent: () => void;
  // The data on the page is being loaded again.
  refreshing: boolean;
  // Reads a history file from this computer; it never leaves the browser.
  onLocalFile: (file: File) => void;
}

// Keeps the URL being typed to itself, so typing re-renders nothing but this form.
function SourceForm({ initialUrl, onApply, recentSources, onRemoveRecent, onClearRecent, refreshing, onLocalFile }: SourceFormProps) {
  const { t } = useI18n();
  const [url, setUrl] = useState(initialUrl);
  const [recentOpen, setRecentOpen] = useState(false);
  const [activeRecent, setActiveRecent] = useState(-1);
  const [hint, setHint] = useState<ReturnType<typeof sourceHint> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Hints wait until typing pauses, so they do not flash on every key.
  useEffect(() => {
    const timer = window.setTimeout(() => setHint(sourceHint(url)), 300);
    return () => window.clearTimeout(timer);
  }, [url]);

  const recentListOpen = recentOpen && recentSources.length > 0;

  const closeRecent = () => {
    setRecentOpen(false);
    setActiveRecent(-1);
  };

  const selectRecentSource = (next: string) => {
    setUrl(next);
    closeRecent();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (key === 'Escape') {
      if (recentListOpen) {
        event.preventDefault();
        closeRecent();
      }
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (recentSources.length === 0) return;
      event.preventDefault();
      if (!recentListOpen) {
        setRecentOpen(true);
        setActiveRecent(key === 'ArrowDown' ? 0 : recentSources.length - 1);
        return;
      }
      const delta = key === 'ArrowDown' ? 1 : -1;
      setActiveRecent(index => {
        if (index < 0) return key === 'ArrowDown' ? 0 : recentSources.length - 1;
        return (index + delta + recentSources.length) % recentSources.length;
      });
      return;
    }
    if (key === 'Enter' && recentListOpen && activeRecent >= 0) {
      event.preventDefault();
      selectRecentSource(recentSources[activeRecent]);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full md:w-64">
      <div className="flex overflow-hidden glass-input w-full shadow-inner">
        <input
          id="data-source-url"
          type="text"
          placeholder={t('source.placeholder')}
          aria-label={t('source.placeholder')}
          role="combobox"
          aria-expanded={recentListOpen}
          aria-controls="recent-data-sources-listbox"
          aria-autocomplete="list"
          aria-activedescendant={recentListOpen && activeRecent >= 0 ? `recent-source-${activeRecent}` : undefined}
          autoComplete="off"
          className="focus-inset bg-transparent px-4 py-3 outline-none text-xs w-full text-accent placeholder:text-accent/30 font-mono"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onFocus={() => {
            if (recentSources.length > 0) {
              setRecentOpen(true);
              setActiveRecent(-1);
            }
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node) || !containerRef.current?.contains(next)) closeRecent();
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          onClick={() => {
            const loaded = onApply(url);
            if (typeof loaded === 'string' && loaded !== url) setUrl(loaded);
          }}
          className="focus-inset glass-button px-4 py-3 flex items-center justify-center font-medium border-l border-accent/40"
          aria-label={t('source.refresh')}
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <p role="status" aria-live="polite" aria-label={t('source.hintLabel')} className={`mt-1 text-[10px] leading-relaxed ${hint?.tone === 'error' ? 'text-alert' : 'text-accent/70'}`}>
        {hint?.key ? t(hint.key, hint.vars) : ''}
      </p>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="glass-button mt-1 px-3 py-1.5 flex items-center justify-center gap-1 text-xs whitespace-nowrap w-full"
      >
        <FolderOpen className="w-3.5 h-3.5" /> {t('local.open')}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        aria-label={t('local.open')}
        className="sr-only"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onLocalFile(file);
        }}
      />
      {/* Out of the flow, so the page does not move when a refresh starts or ends. */}
      <p role="status" aria-label={t('source.refreshStatus')} className="absolute right-0 top-full mt-1 text-[10px] uppercase text-accent/70">
        {refreshing && t('source.refreshing')}
      </p>
      {recentListOpen && (
        <div className="absolute left-0 right-0 mt-2 z-50 border border-accent/40 p-2 font-mono shadow-[0_0_20px_color-mix(in srgb, var(--accent) 15%, transparent)]" style={{ backgroundColor: 'var(--surface)' }}>
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <p id="recent-sources-heading" className="text-[10px] uppercase tracking-widest text-accent/70">{t('source.recent')}</p>
            <button
              type="button"
              onClick={() => {
                onClearRecent();
                closeRecent();
              }}
              onMouseDown={(event) => event.preventDefault()}
              className="text-[10px] uppercase tracking-widest text-alert hover:underline"
            >
              {t('source.clearAll')}
            </button>
          </div>
          <ul
            id="recent-data-sources-listbox"
            role="listbox"
            aria-labelledby="recent-sources-heading"
            aria-describedby="recent-sources-note"
            className="mt-1 max-h-64 overflow-y-auto"
          >
            {recentSources.map((item, index) => (
              <li key={item} role="presentation" className={`flex items-center gap-1 ${index === activeRecent ? 'bg-accent/15' : ''}`}>
                <button
                  type="button"
                  id={`recent-source-${index}`}
                  role="option"
                  aria-selected={index === activeRecent}
                  onClick={() => selectRecentSource(item)}
                  onMouseDown={(event) => event.preventDefault()}
                  title={item}
                  className="min-w-0 flex-1 truncate text-left px-2 py-2 text-xs text-accent hover:text-ink"
                >
                  {item}
                </button>
                <button
                  type="button"
                  aria-label={t('source.remove', { item })}
                  onClick={() => {
                    onRemoveRecent(item);
                    setActiveRecent(-1);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  className="shrink-0 p-2 text-accent/60 hover:text-alert"
                >
                  <X className="w-3 h-3" />
                </button>
              </li>
            ))}
          </ul>
          <p id="recent-sources-note" className="text-[10px] text-accent/50 px-2 pt-2 border-t border-accent/10 leading-relaxed">
            {t('source.note')}
          </p>
        </div>
      )}
    </div>
  );
}

export default SourceForm;
