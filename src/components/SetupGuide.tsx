import { useState } from 'react';
import { X, Copy } from 'lucide-react';
import { useI18n } from '../i18n';
import { setupWorkflow } from '../setupGuide';

interface SetupGuideProps {
  onClose: () => void;
}

function SetupGuide({ onClose }: SetupGuideProps) {
  const { t } = useI18n();
  const [repo, setRepo] = useState('');
  const [copied, setCopied] = useState(false);
  const workflow = setupWorkflow(repo);

  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(workflow);
      setCopied(true);
    } catch {
      // Clipboard blocked: the reader can select the text below.
    }
  };

  return (
    <div className="glass-panel p-6 mb-8 border border-accent/40">
      <div className="flex items-start justify-between gap-4 mb-3">
        <h2 className="text-sm font-bold text-accent uppercase tracking-widest">{t('setup.title')}</h2>
        <button
          type="button"
          onClick={onClose}
          className="glass-button px-2 py-1 flex items-center gap-1 text-xs uppercase"
          aria-label={t('setup.close')}
        >
          <X className="w-3 h-3" /> {t('setup.close')}
        </button>
      </div>
      <ol className="list-decimal pl-5 space-y-1 text-xs text-accent/80">
        <li>{t('setup.step1')}</li>
        <li>{t('setup.step2')}</li>
        <li>{t('setup.step3')}</li>
      </ol>
      <label htmlFor="setup-repo" className="block mt-4 text-[10px] text-accent uppercase tracking-widest">
        {t('setup.repoLabel')}
      </label>
      <input
        id="setup-repo"
        type="text"
        value={repo}
        onChange={event => { setRepo(event.target.value); setCopied(false); }}
        placeholder="owner/repo"
        className="glass-input mt-1 px-3 py-2 text-xs w-full md:w-72 outline-none text-accent font-mono"
      />
      <div className="mt-4">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] text-accent uppercase tracking-widest">{t('setup.workflow')}</span>
          <button type="button" onClick={() => void copy()} className="glass-button px-2 py-1 flex items-center gap-1 text-xs">
            <Copy className="w-3 h-3" /> {copied ? t('setup.copied') : t('setup.copy')}
          </button>
        </div>
        <pre className="p-3 bg-field border border-accent/20 overflow-x-auto text-[11px] text-accent/90 whitespace-pre">
          <code>{workflow}</code>
        </pre>
      </div>
    </div>
  );
}

export default SetupGuide;
