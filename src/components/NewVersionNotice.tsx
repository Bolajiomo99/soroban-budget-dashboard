import { useState } from 'react';
import { BUILD_COMMIT } from '../buildInfo';
import { useI18n } from '../i18n';
import { useNewVersion } from '../useNewVersion';

interface NewVersionNoticeProps {
  commit?: string | null;
  onReload?: () => void;
}

// The development server has no version.json and reloads by itself.
const PAGE_COMMIT = import.meta.env.DEV ? null : BUILD_COMMIT;

function NewVersionNotice({ commit = PAGE_COMMIT, onReload = () => window.location.reload() }: NewVersionNoticeProps) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(false);
  const found = useNewVersion(commit);
  const shown = found && !dismissed;
  return (
    // Always present, so that screen readers announce the text when it appears.
    <div role="status" data-print="hide" className={shown ? 'sticky top-0 z-20 bg-surface border-b border-accent p-4 text-sm flex flex-wrap items-center gap-4' : undefined}>
      {shown && (
        <>
          <p className="min-w-0">{t('version.new')}</p>
          <button type="button" onClick={onReload} className="glass-button px-4 py-2">{t('version.load')}</button>
          <button type="button" onClick={() => setDismissed(true)} className="underline cursor-pointer">{t('version.later')}</button>
        </>
      )}
    </div>
  );
}

export default NewVersionNotice;
