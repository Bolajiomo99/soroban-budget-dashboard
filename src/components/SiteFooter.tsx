import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { BUILD_COMMIT } from '../buildInfo';
import type { StoredItem } from '../browserStorage';
import Footer from './Footer';
import { useI18n } from '../i18n';
import { PLACES, placeOf, reportUrl, SOURCE_KINDS } from '../problemReport';
import type { ProblemReport, SourceKind } from '../problemReport';
import { ACTION_URL, CHANGELOG_URL, CODE_URL, CORE_URL, DISCUSSIONS_URL, DOCS_REPO_URL, DOCS_URL, ISSUE_FORMS_URL, LICENSE_URL } from '../siteLinks';

interface SiteFooterProps {
  source: SourceKind;
  commit?: string | null;
  cleared?: StoredItem[] | null;
  onCleared?: (items: StoredItem[]) => void;
}

const PROJECT_LINKS = [
  { href: DOCS_URL, label: 'footer.docs' },
  { href: CODE_URL, label: 'footer.code' },
  { href: ISSUE_FORMS_URL, label: 'footer.issues' },
  { href: DISCUSSIONS_URL, label: 'footer.discussions' },
  { href: CHANGELOG_URL, label: 'footer.changelog' },
  { href: LICENSE_URL, label: 'footer.license' },
];
const REPOSITORIES = [
  { href: CORE_URL, name: 'soroban-budget-core', purpose: 'footer.core' },
  { href: ACTION_URL, name: 'soroban-budget-action', purpose: 'footer.action' },
  { href: DOCS_REPO_URL, name: 'docs', purpose: 'footer.docsRepo' },
];

function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{children}</a>;
}

// In the flow of the page, so it never covers anything.
function SiteFooter({ source, commit = BUILD_COMMIT, cleared = null, onCleared }: SiteFooterProps) {
  const { t } = useI18n();
  const [reportOpen, setReportOpen] = useState(false);
  const reportId = useId();

  const report: ProblemReport = {
    version: commit ?? 'unknown (built without Git information)',
    browser: navigator.userAgent,
    source: SOURCE_KINDS[source],
    place: PLACES[placeOf(window.location.hostname, import.meta.env.DEV)],
  };
  const sent = [
    { label: 'footer.reportVersion', value: report.version },
    { label: 'footer.reportBrowser', value: report.browser },
    { label: 'footer.reportSource', value: report.source },
    { label: 'footer.reportPlace', value: report.place },
  ];

  return (
    <footer data-print="hide" className="relative z-10 p-4 md:p-8 font-mono text-xs">
      <div className="max-w-7xl mx-auto glass-panel p-6 space-y-4">
        <p>
          {t('footer.version')}{' '}
          {commit === null
            ? t('footer.versionUnknown')
            : <FooterLink href={`${CODE_URL}/commit/${commit}`}>{commit.slice(0, 7)}</FooterLink>}
          {'. '}{t('footer.status')}
        </p>
        <nav aria-label={t('footer.links')}>
          <ul className="flex flex-wrap gap-4">
            {PROJECT_LINKS.map(link => <li key={link.href}><FooterLink href={link.href}>{t(link.label)}</FooterLink></li>)}
            <li>
              <button type="button" aria-expanded={reportOpen} aria-controls={reportId} onClick={() => setReportOpen(open => !open)} className="underline cursor-pointer">
                {t('footer.report')}
              </button>
            </li>
          </ul>
        </nav>
        <div id={reportId} hidden={!reportOpen} className="border border-accent/30 p-4 space-y-4">
          <p>{t('footer.reportIntro')}</p>
          <dl className="space-y-1">
            {sent.map(item => (
              <div key={item.label}>
                <dt className="inline font-bold">{t(item.label)}: </dt>
                <dd className="inline break-words">{item.value}</dd>
              </div>
            ))}
          </dl>
          <p>{t('footer.reportNotSent')}</p>
          <p><FooterLink href={reportUrl(report)}>{t('footer.reportOpen')}</FooterLink></p>
        </div>
        <ul className="space-y-1">
          {REPOSITORIES.map(repo => (
            <li key={repo.href}><FooterLink href={repo.href}>{repo.name}</FooterLink>: {t(repo.purpose)}</li>
          ))}
        </ul>
        {onCleared && <Footer cleared={cleared} onCleared={onCleared} embedded />}
      </div>
    </footer>
  );
}

export default SiteFooter;
