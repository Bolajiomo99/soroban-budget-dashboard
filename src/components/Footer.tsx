import { useEffect, useRef, useState } from 'react';
import { clearStoredItems, storedItems } from '../browserStorage';
import type { StoredItem } from '../browserStorage';
import { GITHUB_POLICY_URL, HOST_POLICY_URL, PRIVACY_DATE, PRIVACY_HISTORY_URL, REQUESTS } from '../requests';
import { useI18n } from '../i18n';

const LINK = 'underline hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const REPO_URL = 'https://github.com/BudgetGate/soroban-budget-dashboard';
const PRIVACY_HASH = '#privacy';

function External({ href, children }: { href: string; children: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{children}</a>;
}

function StoredList({ items }: { items: StoredItem[] }) {
  const { t } = useI18n();
  return (
    <ul className="list-disc pl-5 mt-1">
      {items.map(item => <li key={item.id}>{t(`privacy.stored.${item.id}`)}{item.count > 1 && ` (${item.count})`}</li>)}
    </ul>
  );
}

interface FooterProps {
  // What the reader's last deletion removed; null before one. Kept by App, since the page starts again.
  cleared: StoredItem[] | null;
  onCleared: (items: StoredItem[]) => void;
  embedded?: boolean;
}

// The privacy panel (#168): every request the site makes and everything it keeps. #privacy in the
// page's address opens it, so the README and the docs can link to it.
function Footer({ cleared, onCleared, embedded = false }: FooterProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => cleared !== null || window.location.hash === PRIVACY_HASH);
  const [items, setItems] = useState<StoredItem[]>(storedItems);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const result = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash !== PRIVACY_HASH) return;
      setOpen(true);
      setItems(storedItems());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // The page above is still growing when it opens from a link, so the browser's own jump misses.
  useEffect(() => {
    if (window.location.hash === PRIVACY_HASH) panel.current?.scrollIntoView?.();
  }, []);
  useEffect(() => {
    if (cleared) result.current?.focus();
  }, [cleared]);

  const toggle = (next: boolean) => {
    setOpen(next);
    // Settings changed since the page was opened show up when the panel opens.
    if (next) setItems(storedItems());
  };
  const clear = () => {
    const removed = clearStoredItems();
    const left = storedItems();
    setItems(left);
    setFailed(left.length > 0);
    if (left.length === 0) onCleared(removed);
  };

  const Tag = embedded ? 'div' : 'footer';
  return (
    <Tag ref={panel as never} id="privacy" data-print="hide" className={embedded ? 'text-xs text-soft font-mono' : 'relative z-10 max-w-7xl mx-auto px-4 md:px-8 pb-8 text-xs text-soft font-mono'}>
      <p className="flex flex-wrap gap-4 mb-3">
        <a href={PRIVACY_HASH} onClick={() => toggle(true)} className={LINK}>{t('privacy.link')}</a>
        <External href={REPO_URL}>{t('privacy.source')}</External>
      </p>
      <details open={open} onToggle={event => { if (event.currentTarget.open !== open) toggle(event.currentTarget.open); }} className="glass-panel p-4">
        <summary className="cursor-pointer text-accent font-bold">{t('privacy.title')}</summary>
        <div className="mt-4 space-y-4 leading-relaxed max-w-3xl">
          <p>{t('privacy.intro')}</p>
          <dl className="space-y-3">
            {REQUESTS.map(({ id }) => (
              <div key={id} className="border-l-2 border-accent/40 pl-3">
                <dt className="font-bold text-ink">{t(`privacy.${id}.name`)}</dt>
                <dd>{t(`privacy.${id}.when`)}</dd>
                <dd>{t(`privacy.${id}.sees`)}{id === 'github' && <> <External href={GITHUB_POLICY_URL}>{t('privacy.githubPolicy')}</External></>}</dd>
              </div>
            ))}
          </dl>
          <p>{t('privacy.links')}</p>
          <p>{t('privacy.host')} <External href={HOST_POLICY_URL}>{t('privacy.hostPolicy')}</External>. {t('privacy.copies')}</p>

          <h2 className="font-bold text-ink">{t('privacy.keptTitle')}</h2>
          <p>{t('privacy.kept')}</p>
          {cleared && cleared.length > 0 && (
            <div ref={result} tabIndex={-1} role="status" className="border border-accent/40 p-3">
              <p>{t('privacy.cleared')}</p>
              <StoredList items={cleared} />
            </div>
          )}
          {items.length === 0 ? <p>{t('privacy.nothing')}</p> : (
            <div>
              <p>{t('privacy.now')}</p>
              <StoredList items={items} />
              <p className="mt-3">{t('privacy.clearNote')}</p>
              <button type="button" onClick={clear} className="glass-button mt-2 px-3 py-2">{t('privacy.clear')}</button>
            </div>
          )}
          {failed && <p role="alert" className="text-alert">{t('privacy.failed')}</p>}

          <p>{t('privacy.updated', { date: PRIVACY_DATE })} <External href={PRIVACY_HISTORY_URL}>{t('privacy.history')}</External></p>
        </div>
      </details>
    </Tag>
  );
}

export default Footer;
