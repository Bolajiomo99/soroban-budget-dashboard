import type { NetworkKind, NetworkLabel } from '../networkLabel';
import { NETWORK_GUIDE_URL } from '../docsLinks';

// A mark per kind, so networks differ without colour; the name is always written out as well.
const MARKS: Record<NetworkKind, string> = {
  mainnet: '●',
  testnet: '◐',
  futurenet: '◇',
  local: '⌂',
  other: '?',
  'not-recorded': '–',
};

// The network as a small label. A shortened passphrase keeps its full text in the tooltip and for
// screen readers; "not recorded" says why.
export function NetworkBadge({ label }: { label: NetworkLabel }) {
  const cut = label.text !== label.full;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1 border max-w-full ${label.kind === 'testnet' ? 'border-dashed' : ''} ${label.kind === 'not-recorded' ? 'border-accent/30 text-accent/60' : 'border-accent/40 text-ink'}`}
      title={cut ? label.full : undefined}
    >
      <span aria-hidden="true">{MARKS[label.kind]}</span>
      <span className="break-all normal-case">{label.text}</span>
      {cut && <span className="sr-only"> ({label.full})</span>}
    </span>
  );
}

// The hint for testnet results: mainnet costs can differ.
export function TestnetHint() {
  return (
    <span className="normal-case">
      Testnet costs can differ on mainnet: limits, protocol version and ledger state are not the same.{' '}
      <a href={NETWORK_GUIDE_URL} target="_blank" rel="noopener noreferrer" className="underline">About networks</a>
    </span>
  );
}
