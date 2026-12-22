import { useState } from 'react';
import { NEWS } from '../buildInfo';
import { useI18n } from '../i18n';
import type { NewsEntry } from '../newsEntry';
import { CHANGELOG_URL, CODE_URL } from '../siteLinks';
import { markNewsRead, unreadNews } from '../whatsNew';

// The newest changelog entries, folded, until the reader marks them as read.
function WhatsNew({ news = NEWS }: { news?: NewsEntry[] }) {
  const { t } = useI18n();
  const [unread, setUnread] = useState(() => unreadNews(news));
  if (unread.length === 0) return null;

  const markRead = () => {
    markNewsRead(news);
    setUnread([]);
  };

  return (
    <section aria-label={t('news.title')} data-print="hide" className="glass-panel p-4 text-xs flex flex-wrap items-start justify-between gap-4">
      <details className="min-w-0">
        <summary className="cursor-pointer font-bold">{t('news.title')} ({unread.length})</summary>
        {/* The changelog is written in English. */}
        <ul lang="en" className="space-y-1 mt-4">
          {unread.map(entry => (
            <li key={`${entry.pr}-${entry.text}`}>
              {entry.date} · {entry.kind}: {entry.text}{' '}
              <a href={`${CODE_URL}/pull/${entry.pr}`} target="_blank" rel="noopener noreferrer" className="underline">#{entry.pr}</a>
            </li>
          ))}
        </ul>
        <p className="mt-4"><a href={CHANGELOG_URL} target="_blank" rel="noopener noreferrer" className="underline">{t('news.all')}</a></p>
      </details>
      <button type="button" onClick={markRead} className="underline cursor-pointer">{t('news.read')}</button>
    </section>
  );
}

export default WhatsNew;
