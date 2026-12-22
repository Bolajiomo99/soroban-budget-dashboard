import { Activity, BookOpen, Keyboard } from 'lucide-react';
import SourceForm from './SourceForm';
import ThemeSwitch from './ThemeSwitch';
import { useTheme } from '../useTheme';
import { useI18n } from '../i18n';
import { LANGUAGES } from '../i18n/core';
import type { Language } from '../i18n/core';

interface HeaderProps {
  initialSource: string;
  // Returns the address that is loaded when it differs from the one typed (a converted page link).
  onApplySource: (url: string) => string | void;
  recentSources: string[];
  onRemoveRecent: (url: string) => void;
  onClearRecent: () => void;
  onShowShortcuts: () => void;
  refreshing: boolean;
  onLocalFile: (file: File) => void;
}

function Header({ initialSource, onApplySource, recentSources, onRemoveRecent, onClearRecent, onShowShortcuts, refreshing, onLocalFile }: HeaderProps) {
  const { t, language, setLanguage } = useI18n();
  const [choice, setChoice] = useTheme();
  return (
    <header className="mb-10 flex flex-col md:flex-row items-start md:items-center justify-between pb-6 gap-6 glass-panel p-6 relative">
      <div className="flex items-center gap-4 relative z-10 min-w-0 max-w-full md:shrink-0">
        <div className="shrink-0 bg-accent/10 p-3 border border-accent/30 shadow-[0_0_15px_color-mix(in srgb, var(--accent) 30%, transparent)]">
          <Activity className="w-8 h-8 text-accent" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-wider sm:tracking-widest break-words text-accent uppercase" style={{ textShadow: '0 0 10px color-mix(in srgb, var(--accent) 50%, transparent)' }}>Budget Gate</h1>
          <p className="text-xs text-accent/70 font-mono tracking-widest uppercase mt-1">{t('app.subtitle')}</p>
        </div>
      </div>

      <div data-print="hide" className="flex items-center gap-4 text-sm w-full md:w-auto relative z-10 flex-wrap">
        <label className="flex items-center gap-2 text-xs text-accent/70 uppercase tracking-widest">
          <span className="sr-only">{t('language.label')}</span>
          <select
            aria-label={t('language.label')}
            value={language}
            onChange={event => setLanguage(event.target.value as Language)}
            className="glass-input text-accent text-xs px-2 py-2 outline-none cursor-pointer font-mono"
          >
            {LANGUAGES.map(option => (
              <option key={option.value} value={option.value} className="bg-surface">
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </label>

        <a
          href="https://budgetgate.github.io/docs/dashboard/"
          target="_blank"
          rel="noopener noreferrer"
          className="glass-button px-4 py-3 flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <BookOpen className="w-4 h-4" />
          {t('nav.docs')}
        </a>

        <button
          type="button"
          onClick={onShowShortcuts}
          className="glass-button px-4 py-3 flex items-center justify-center gap-2 whitespace-nowrap"
          aria-keyshortcuts="?"
        >
          <Keyboard className="w-4 h-4" />
          {t('nav.shortcuts')}
        </button>

        <ThemeSwitch choice={choice} onChoose={setChoice} />

        <SourceForm initialUrl={initialSource} onApply={onApplySource} recentSources={recentSources} onRemoveRecent={onRemoveRecent} onClearRecent={onClearRecent} refreshing={refreshing} onLocalFile={onLocalFile} />
      </div>
    </header>
  );
}

export default Header;
