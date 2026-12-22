import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, GitCompare, Link2, Unlink, X } from 'lucide-react';
import type { HistoryState } from '../useHistory';
import { useSecondHistory } from '../useHistory';
import { compareValues, compareWarnings, latestFunctions, pairFunctions, sourceLabel } from '../compare';
import type { ComparedMetric, ManualPair, ProjectFunctions } from '../compare';
import { useI18n } from '../i18n';
import type { Translate } from '../i18n';
import ScrollBox from './ScrollBox';

function formatValue(value: number | null, t: Translate, locale: string): string {
  if (value === null) return t('compare.notReported');
  return new Intl.NumberFormat(locale).format(value);
}

function formatDifference({ a, b, difference }: ComparedMetric, t: Translate): string {
  if (difference === null) return a === 0 && b !== null ? t('compare.noPctOfZero') : t('compare.notComparable');
  const rounded = Math.round(difference * 10) / 10;
  if (rounded === 0) return difference === 0 ? '±0%' : `${difference > 0 ? '+' : '-'}<0.1%`;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

const th = 'px-3 py-2 text-[10px] text-accent/60 uppercase tracking-widest font-normal text-left';
const td = 'px-3 py-2 text-xs';

// What one side shows when it has no history to compare yet.
function sideStatus(state: HistoryState | null, t: Translate): string | null {
  if (!state) return null;
  switch (state.status) {
    case 'loading': return t('compare.loading');
    case 'empty': return t('compare.noSnapshots');
    case 'rate-limited': return t('compare.couldNotLoad', { message: state.error.message });
    case 'failed': return t('compare.couldNotLoad', { message: state.error.message });
    case 'index': return 'This source is an index of histories.';
    case 'ready': return null;
  }
}

function ProjectCard({ side, label, project, status, error }: { side: 'A' | 'B'; label: string; project: ProjectFunctions | null; status: string | null; error: boolean }) {
  const { t } = useI18n();
  return (
    <div className="border border-accent/20 bg-accent/5 p-3 text-xs min-w-0" aria-label={t('compare.project', { side })} role="group">
      <p className="text-accent font-bold break-all">
        <span className="text-accent/60">{side}:</span> {label}
      </p>
      {project ? (
        <p className="text-accent/70 mt-1">
          {t('compare.projectInfo', {
            network: project.snapshot.network || t('compare.networkNotRecorded'),
            schema: project.snapshot.schema_version,
            commit: project.snapshot.commit_sha ? project.snapshot.commit_sha.slice(0, 7) : t('compare.withoutCommit'),
            time: project.snapshot.generated_at || t('compare.timeNotRecorded'),
            count: project.functions.size,
            functionWord: project.functions.size === 1 ? t('status.functionOne') : t('status.functionMany'),
          })}
        </p>
      ) : (
        <p className={`mt-1 ${error ? 'text-alert' : 'text-accent/60'}`} role={error ? 'alert' : undefined}>
          {status}
        </p>
      )}
    </div>
  );
}

interface CompareProjectsProps {
  // The page's own source ('' is the sample data) and its state: project A.
  source: string;
  state: HistoryState;
}

// A second data source next to the page's own, and a table of both projects' latest values.
// The second source loads on its own, so an error on either side leaves the other as it is.
function CompareProjects({ source, state }: CompareProjectsProps) {
  const { t, language } = useI18n();
  const second = useSecondHistory();
  const [url, setUrl] = useState('');
  const [manual, setManual] = useState<ManualPair[]>([]);
  const [pickA, setPickA] = useState('');
  const [pickB, setPickB] = useState('');

  const projectA = useMemo(() => (state.status === 'ready' ? latestFunctions(state.history) : null), [state]);
  const secondState = second.state;
  const projectB = useMemo(
    () => (secondState?.status === 'ready' ? latestFunctions(secondState.history) : null),
    [secondState],
  );

  const pairing = useMemo(
    () => (projectA && projectB ? pairFunctions([...projectA.functions.keys()], [...projectB.functions.keys()], manual) : null),
    [projectA, projectB, manual],
  );
  const warnings = projectA && projectB ? compareWarnings(projectA.snapshot, projectB.snapshot) : [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = url.trim();
    if (next) second.load(next);
  };

  const remove = () => {
    second.clear();
    setUrl('');
    setManual([]);
  };

  // The pick falls back to the first function still without a partner.
  const chosenA = pairing?.unpairedA.includes(pickA) ? pickA : (pairing?.unpairedA[0] ?? '');
  const chosenB = pairing?.unpairedB.includes(pickB) ? pickB : (pairing?.unpairedB[0] ?? '');
  const pairByHand = () => {
    if (chosenA && chosenB) setManual(current => [...current, { a: chosenA, b: chosenB }]);
  };
  const unpair = (a: string, b: string) => setManual(current => current.filter(p => p.a !== a || p.b !== b));

  const labelA = sourceLabel(source);
  const labelB = second.source === null ? '' : sourceLabel(second.source);

  return (
    <section className="p-6 bg-surface/40 border border-accent/20" aria-label={t('compare.title')}>
      <h3 className="text-sm font-bold text-accent uppercase tracking-widest mb-1 flex items-center gap-2">
        <GitCompare className="w-4 h-4" aria-hidden /> {t('compare.title')}
      </h3>
      <p className="text-[10px] text-accent/50 uppercase mb-4">
        {t('compare.description')}
      </p>

      <form onSubmit={submit} className="flex flex-col sm:flex-row gap-2 mb-4">
        <label htmlFor="compare-source" className="sr-only">{t('compare.secondSource')}</label>
        <input
          id="compare-source"
          type="text"
          value={url}
          onChange={event => setUrl(event.target.value)}
          placeholder={t('compare.placeholder')}
          className="glass-input text-accent text-xs p-2 flex-1 min-w-0 outline-none font-mono"
        />
        <button type="submit" className="glass-button px-4 py-2 text-xs whitespace-nowrap flex items-center gap-2" disabled={!url.trim()}>
          <GitCompare className="w-4 h-4" aria-hidden /> {t('compare.compare')}
        </button>
        {second.source !== null && (
          <button type="button" onClick={remove} className="glass-button px-4 py-2 text-xs whitespace-nowrap flex items-center gap-2">
            <X className="w-4 h-4" aria-hidden /> {t('compare.remove')}
          </button>
        )}
      </form>

      {second.source !== null && (
        <>
          <div className="grid gap-3 md:grid-cols-2 mb-4">
            <ProjectCard side="A" label={labelA} project={projectA} status={sideStatus(state, t)} error={state.status === 'failed' || state.status === 'rate-limited'} />
            <ProjectCard side="B" label={labelB} project={projectB} status={sideStatus(secondState, t)} error={secondState?.status === 'failed' || secondState?.status === 'rate-limited'} />
          </div>

          {projectA && projectB && pairing && (
            <>
              <div className="space-y-2 mb-4">
                {warnings.map(w => (
                  <p key={w.kind} role="alert" className="text-xs text-alert border-l-2 border-alert pl-3 py-1 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden /> <span>{w.text}</span>
                  </p>
                ))}
                <p className="text-[10px] text-accent/60 border-l-2 border-accent/40 pl-3 py-1">
                  {t('compare.protocolNote')}
                </p>
              </div>

              {pairing.pairs.length === 0 ? (
                <p className="text-xs text-accent/70 mb-4">{t('compare.noSameName')}</p>
              ) : (
                <ScrollBox label={t('compare.caption')} className="overflow-x-auto mb-4">
                  <table className="w-full border-collapse font-mono">
                    <caption className="sr-only">{t('compare.caption')}</caption>
                    <thead>
                      <tr className="border-b border-accent/20">
                        <th className={th} scope="col">{t('compare.functions')}</th>
                        <th className={th} scope="col">{t('compare.metric')}</th>
                        <th className={`${th} text-right`} scope="col">A</th>
                        <th className={`${th} text-right`} scope="col">B</th>
                        <th className={`${th} text-right`} scope="col">{t('compare.vs')}</th>
                      </tr>
                    </thead>
                    {pairing.pairs.map(pair => {
                      const metrics = compareValues(projectA.functions.get(pair.a), projectB.functions.get(pair.b));
                      const name = pair.how === 'name' ? pair.a : `${pair.a} ↔ ${pair.b}`;
                      return (
                        <tbody key={`${pair.a}\u0000${pair.b}`} className="border-b border-accent/20">
                          {metrics.map((m, i) => (
                            <tr key={m.key} className="border-b border-accent/5">
                              {i === 0 && (
                                <th scope="rowgroup" rowSpan={metrics.length} className={`${td} text-left align-top text-accent font-bold`}>
                                  {name}
                                  {pair.how === 'hand' && (
                                    <span className="block font-normal text-[10px] text-accent/60 mt-1">
                                      {t('compare.pairedByHand')}{' '}
                                      <button type="button" onClick={() => unpair(pair.a, pair.b)} className="underline inline-flex items-center gap-1" aria-label={t('compare.unpairAria', { a: pair.a, b: pair.b })}>
                                        <Unlink className="w-3 h-3" aria-hidden /> {t('compare.unpair')}
                                      </button>
                                    </span>
                                  )}
                                </th>
                              )}
                              <th scope="row" className={`${td} text-left font-normal text-accent/70`}>{t(`metric.${m.key}`)}</th>
                              <td className={`${td} text-right tabular-nums ${m.a === null ? 'text-accent/40' : 'text-ink'}`}>{formatValue(m.a, t, language)}</td>
                              <td className={`${td} text-right tabular-nums ${m.b === null ? 'text-accent/40' : 'text-ink'}`}>{formatValue(m.b, t, language)}</td>
                              <td className={`${td} text-right tabular-nums ${m.difference === null ? 'text-accent/40' : m.difference > 0 ? 'text-alert' : 'text-accent'}`}>
                                {formatDifference(m, t)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                  <p className="text-[10px] text-accent/50 mt-2">
                    {t('compare.vsNote')}
                  </p>
                </ScrollBox>
              )}

              {(pairing.unpairedA.length > 0 || pairing.unpairedB.length > 0) && (
                <div className="border-t border-accent/20 pt-4 text-xs">
                  <p className="text-accent/70 mb-2">
                    {t('compare.onlyInA', { names: pairing.unpairedA.join(', ') || t('compare.none'), namesB: pairing.unpairedB.join(', ') || t('compare.none') })}
                  </p>
                  {pairing.unpairedA.length > 0 && pairing.unpairedB.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                      <label className="flex flex-col gap-1 text-[10px] text-accent uppercase tracking-widest">
                        {t('compare.functionInA')}
                        <select value={chosenA} onChange={event => setPickA(event.target.value)} className="glass-input text-accent text-xs p-2 font-mono normal-case tracking-normal">
                          {pairing.unpairedA.map(n => <option key={n} value={n} className="bg-surface">{n}</option>)}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-accent uppercase tracking-widest">
                        {t('compare.functionInB')}
                        <select value={chosenB} onChange={event => setPickB(event.target.value)} className="glass-input text-accent text-xs p-2 font-mono normal-case tracking-normal">
                          {pairing.unpairedB.map(n => <option key={n} value={n} className="bg-surface">{n}</option>)}
                        </select>
                      </label>
                      <button type="button" onClick={pairByHand} className="glass-button px-4 py-2 text-xs whitespace-nowrap flex items-center gap-2">
                        <Link2 className="w-4 h-4" aria-hidden /> {t('compare.pairByHand')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export default CompareProjects;
