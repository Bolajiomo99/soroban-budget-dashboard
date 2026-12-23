import { memo, useContext, useEffect, useState } from 'react';
import { TrendingUp, CheckCircle2 } from 'lucide-react';
import { CAP_HORIZON_COMMITS, CAP_WARNING_PCT, CAP_WINDOW, CREEP_RISES, CREEP_TOTAL_PCT } from '../trends';
import { METRIC_LABELS } from '../metrics';
import type { CapTrend, CreepTrend, Trend } from '../trends';
import { alertId, alertValue, canStoreMutes, loadMutes, muteStatus, saveMutes } from '../mutedAlerts';
import type { MuteMode, Mutes } from '../mutedAlerts';
import { DEFAULT_THRESHOLDS } from '../thresholds';
import type { Thresholds } from '../thresholds';
import type { SteadyFall } from '../improvements';
import SteadyFalls from './SteadyFalls';
import CapProjectionChart from './CapProjectionChart';
import { formatDecimal, METRIC_UNITS, numberFormatter } from '../numbers';
import { NumberSettingsContext } from '../numberContext';
import { Num } from './Num';
import { ALERT_GUIDE_URL } from '../docsLinks';
import { useI18n } from '../i18n';
import type { Translate } from '../i18n';
import type { NetworkLabel } from '../networkLabel';
import { NetworkBadge } from './NetworkBadge';

const oneDecimal = (n: number) => formatDecimal(n);
// The muted list names the value it was muted at in plain digits (#217).
const integer = new Intl.NumberFormat('en-US');

function CapLine({ trend }: { trend: CapTrend }) {
  const { t } = useI18n();
  const limitPct = trend.limitPct ?? CAP_WARNING_PCT;
  const latest = trend.recent[trend.recent.length - 1];
  return (
    <>
      <p>
        {t('alerts.capShare', { pct: oneDecimal(latest) })}{' '}
        {trend.commitsToWarning === 0
          ? `at or above ${limitPct}%`
          : `projected to reach ${limitPct}% in about ${trend.commitsToWarning} commit${trend.commitsToWarning === 1 ? '' : 's'} (+${oneDecimal(trend.slope)} points per commit)`}
      </p>
      <p className="text-accent/50">{t('alerts.last', { count: trend.recent.length, values: trend.recent.map(p => `${oneDecimal(p)}%`).join(', ') })}</p>
      <CapProjectionChart trend={trend} />
    </>
  );
}

function CreepLine({ trend }: { trend: CreepTrend }) {
  const { t } = useI18n();
  const settings = useContext(NumberSettingsContext);
  const limitPct = trend.limitPct ?? CREEP_TOTAL_PCT;
  const format = numberFormatter(trend.values, METRIC_UNITS[trend.metric], settings);
  return (
    <>
      <p>
        {METRIC_LABELS[trend.metric]} rose in each of the last {trend.values.length - 1} measurements, +{oneDecimal(trend.totalPct)}% in total
        {trend.largestStepPct <= limitPct && ` (no single step above ${limitPct}%)`}
      </p>
      <p className="text-accent/50">
        {trend.values.map((v, i) => (
          <span key={i}>
            {i > 0 && ' → '}
            <Num shown={format(v)} /> ({trend.commits[i] || t('alerts.noCommit')})
          </span>
        ))}
      </p>
    </>
  );
}

// What the alert is about, in words, for mute and restore buttons.
function alertLabel(alert: Trend, t: Translate): string {
  return alert.kind === 'cap'
    ? t('alerts.capSubject', { name: alert.name })
    : t('alerts.metricSubject', { metric: t(`metric.${alert.metric}`), name: alert.name });
}

function formatValue(t: Trend): string {
  return t.kind === 'cap' ? `${oneDecimal(alertValue(t))}%` : integer.format(alertValue(t));
}

const MUTE_MODES: { mode: MuteMode; textKey: string; labelKey: string }[] = [
  { mode: 'until-change', textKey: 'alerts.untilChanges', labelKey: 'alerts.untilChangesLabel' },
  { mode: 'always', textKey: 'alerts.forGood', labelKey: 'alerts.forGoodLabel' },
];

const LINK_BUTTON = 'underline hover:text-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent';

interface TrendAlertsProps {
  trends: Trend[];
  capRuleApplies: boolean;
  snapshotCount: number;
  onSelect: (name: string) => void;
  // The data source the alerts belong to; mutes are kept per source.
  sourceKey: string;
  // The limits the reader chose; the constants above are the defaults.
  thresholds?: Thresholds;
  // The network of the latest snapshot the alerts read (#113).
  network?: NetworkLabel;
  // Falls over several commits, listed after the alerts and apart from them (#121).
  falls?: SteadyFall[];
}

const NO_FALLS: SteadyFall[] = [];

// Functions trending toward a network cap or creeping up over several commits, which the
// single-commit regression card cannot see.
function TrendAlerts({ trends, capRuleApplies, snapshotCount, onSelect, sourceKey, thresholds = DEFAULT_THRESHOLDS, network, falls = NO_FALLS }: TrendAlertsProps) {
  const [mutes, setMutes] = useState<Mutes>(() => loadMutes(sourceKey));
  const { t } = useI18n();
  const [showMuted, setShowMuted] = useState(false);
  const storable = canStoreMutes(sourceKey);

  const status = new Map(trends.map(t => [t, muteStatus(t, mutes[alertId(t)])]));
  const active = trends.filter(t => status.get(t) !== 'muted');
  const muted = trends.filter(t => status.get(t) === 'muted');

  // A mute whose alert came back is dropped, so the alert stays back even if the value
  // later improves. Adjusting state while rendering re-renders at once, before the effect.
  const expired = trends.filter(t => status.get(t) === 'expired').map(alertId);
  if (expired.length > 0) {
    const next = { ...mutes };
    for (const id of expired) delete next[id];
    setMutes(next);
  }

  useEffect(() => saveMutes(sourceKey, mutes), [mutes, sourceKey]);

  const mute = (t: Trend, mode: MuteMode) => setMutes({ ...mutes, [alertId(t)]: { mode, value: alertValue(t) } });
  const restore = (t: Trend) => {
    const next = { ...mutes };
    delete next[alertId(t)];
    setMutes(next);
  };

  const flagged = active.length > 0;
  const hasComparison = snapshotCount >= 2;
  return (
    <section
      aria-label={t('alerts.title')}
      className={`glass-panel p-6 mb-8 font-mono ${flagged ? 'border border-alert bg-alert/5' : 'border border-accent/30'}`}
    >
      <div className={`flex items-center gap-2 mb-4 ${flagged ? 'text-alert' : 'text-accent'}`}>
        {flagged ? <TrendingUp className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
        <h2 className="text-sm font-bold tracking-widest uppercase">{t('alerts.title')}</h2>
      </div>
      {network && (
        <p className="text-[10px] text-accent/60 uppercase mb-3 flex flex-wrap items-center gap-2">
          <span>{t('tables.network')}</span> <NetworkBadge label={network} />
        </p>
      )}
      {!hasComparison ? (
        <p className="text-xs text-accent/80">{t('alerts.needTwo')}</p>
      ) : flagged ? (
        <ul className="space-y-4">
          {active.map(alert => (
            <li key={alertId(alert)} className="text-xs text-accent/80 leading-relaxed border-l-2 border-alert pl-3">
              <button
                type="button"
                onClick={() => onSelect(alert.name)}
                className="text-alert font-bold hover:underline mb-1"
                aria-label={t('alerts.showHistory', { name: alert.name })}
              >
                ▲ {alert.name}
              </button>
              {alert.kind === 'cap' ? <CapLine trend={alert} /> : <CreepLine trend={alert} />}
              <p className="text-accent/50 mt-1">
                {t('alerts.mute')}{' '}
                {MUTE_MODES.map(({ mode, textKey, labelKey }, i) => (
                  <span key={mode}>
                    {i > 0 && ' · '}
                    <button type="button" onClick={() => mute(alert, mode)} className={LINK_BUTTON} aria-label={t('alerts.muteAlert', { subject: alertLabel(alert, t), when: t(labelKey) })}>
                      {t(textKey)}
                    </button>
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      ) : muted.length > 0 ? (
        <p className="text-xs text-accent/80">{t('alerts.everyMuted')}</p>
      ) : (
        <p className="text-xs text-accent/80">{t('alerts.none')}</p>
      )}
      {hasComparison && muted.length > 0 && (
        <div className="mt-4 text-xs text-accent/80">
          <p>
            {muted.length === 1 ? t('alerts.mutedOne', { count: muted.length }) : t('alerts.mutedMany', { count: muted.length })}{' '}
            <button type="button" onClick={() => setShowMuted(s => !s)} className={LINK_BUTTON} aria-expanded={showMuted}>
              {showMuted ? t('alerts.hideMuted') : t('alerts.showMuted')}
            </button>
          </p>
          {showMuted && (
            <ul aria-label={t('alerts.mutedAria')} className="mt-2 space-y-1">
              {muted.map(alert => (
                <li key={alertId(alert)} className="text-accent/60">
                  {t('alerts.mutedItem', {
                    name: alert.name,
                    what: alert.kind === 'cap' ? t('alerts.mutedShare') : t(`metric.${alert.metric}`),
                    value: formatValue(alert),
                  })}
                  {mutes[alertId(alert)].mode === 'always' ? t('alerts.mutedForGood') : t('alerts.mutedUntil')}.{' '}
                  <button type="button" onClick={() => restore(alert)} className={LINK_BUTTON} aria-label={t('alerts.restoreAlert', { subject: alertLabel(alert, t) })}>
                    {t('alerts.restore')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="text-[10px] text-accent/50 uppercase mt-4 leading-relaxed">
        Rules: a line through the share of network cap over the last {CAP_WINDOW} measurements, alerting when it reaches {thresholds.capWarningPct}% within {CAP_HORIZON_COMMITS} commits; creep is a metric that rose in each of the last {CREEP_RISES} measurements and by {thresholds.creepTotalPct}% or more in total.
        {hasComparison && !capRuleApplies && ` The cap rule needs ${CAP_WINDOW} measurements with a network-cap figure, which no function has here.`}
      </p>
      {hasComparison && (
        <p className="text-[10px] text-accent/50 uppercase mt-2 leading-relaxed">
          {storable ? t('alerts.mutedStored') : t('alerts.mutedNotStored')}
        </p>
      )}
      <a href={ALERT_GUIDE_URL} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-xs text-accent underline hover:text-ink">
        {t('alerts.guide')}
      </a>
      <SteadyFalls falls={falls} onSelect={onSelect} />
    </section>
  );
}

export default memo(TrendAlerts);
