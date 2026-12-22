import { copiedNumber, METRIC_UNITS } from '../numbers';
import type { EarlierLow } from '../improvements';
import type { MetricKey } from '../metrics';
import { useI18n } from '../i18n';

// Says that a fall undoes an earlier rise: back to the value before it, or only part of the way.
function FallNote({ returnTo, after, metric }: { returnTo: EarlierLow; after: number; metric: MetricKey }) {
  const { t, language } = useI18n();
  const value = copiedNumber(returnTo.value, METRIC_UNITS[metric], language);
  const commit = returnTo.commit || t('common.notRecorded');
  return <>{t(after > returnTo.value ? 'falls.partReturn' : 'falls.return', { value, commit })}</>;
}

export default FallNote;
