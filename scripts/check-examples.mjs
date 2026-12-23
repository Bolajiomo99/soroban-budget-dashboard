// Checks that every live example (src/examples.json, #104) can still be loaded as the page loads
// it: the address answers 200, sends Access-Control-Allow-Origin, and holds JSON with snapshots
// of a schema version the dashboard reads. Run weekly by .github/workflows/live-examples.yml.
//
//   node scripts/check-examples.mjs
import data from '../src/examples.json' with { type: 'json' };

// As in src/api.ts (SUPPORTED_SCHEMA_VERSIONS).
const SUPPORTED = new Set(['1.0', '2.0']);
const ORIGIN = 'https://budgetgate-dashboard.vercel.app';

function snapshotsOf(body) {
  if (Array.isArray(body)) return body;
  if (body && Array.isArray(body.snapshots)) return body.snapshots;
  if (body && typeof body === 'object' && 'schema_version' in body) return [body];
  return null;
}

async function check(example) {
  const response = await fetch(example.source, { headers: { Origin: ORIGIN } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const allowed = response.headers.get('access-control-allow-origin');
  if (allowed !== '*' && allowed !== ORIGIN) throw new Error(`no Access-Control-Allow-Origin for ${ORIGIN} (got ${allowed ?? 'none'})`);
  let body;
  try {
    body = JSON.parse(await response.text());
  } catch {
    throw new Error('the answer is not JSON');
  }
  const snapshots = snapshotsOf(body);
  if (!snapshots || snapshots.length === 0) throw new Error('no snapshots');
  for (const [i, snapshot] of snapshots.entries()) {
    if (!SUPPORTED.has(snapshot?.schema_version)) throw new Error(`snapshot ${i + 1} has schema_version ${JSON.stringify(snapshot?.schema_version)}`);
    if (!Array.isArray(snapshot.functions)) throw new Error(`snapshot ${i + 1} has no functions array`);
  }
  const latest = snapshots[snapshots.length - 1];
  return `${snapshots.length} snapshot${snapshots.length === 1 ? '' : 's'}, latest ${latest.generated_at || 'not timed'} on ${latest.network || 'no network'}`;
}

let failed = 0;
const lines = ['| Example | Address | Result |', '| --- | --- | --- |'];
for (const example of data.examples) {
  try {
    const result = await check(example);
    console.log(`ok   ${example.id}: ${result}`);
    lines.push(`| ${example.id} | ${example.source} | ok: ${result} |`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${example.id} (${example.source}): ${error.message}`);
    lines.push(`| ${example.id} | ${example.source} | **failed**: ${error.message} |`);
  }
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Live examples\n\n${lines.join('\n')}\n`);
}
if (failed > 0) {
  console.error(`${failed} of ${data.examples.length} live examples could not be loaded. Fix or replace them in src/examples.json.`);
  process.exitCode = 1;
}
