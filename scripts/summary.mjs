// Prints the broker's compatibility matrix as a Markdown table (CI appends it to the run's summary page):
// which consumer version was verified against which provider version, and with what result.
import { BROKER_URL } from './lib.mjs';

/** checkout-web has an HTTP contract with product-service, warehouse-worker a message (event) contract. */
const CONSUMERS = [
  ['checkout-web', 'HTTP'],
  ['warehouse-worker', 'messages'],
];

/** The branch a version in the matrix was published from, or empty. */
const branchOf = (version) => version?.branchVersions?.[0]?.name ?? '';

const rows = [];
for (const [consumer, kind] of CONSUMERS) {
  const url = `${BROKER_URL}/matrix?q[][pacticipant]=${consumer}&q[][pacticipant]=product-service&latestby=cvpv`;
  const response = await fetch(url, { headers: { Accept: 'application/hal+json' } });
  if (!response.ok) {
    console.error(`Broker answered ${response.status} for ${url}`);
    process.exit(1);
  }
  const { matrix } = await response.json();
  for (const row of matrix) {
    const result = row.verificationResult;
    const verified = result ? (result.success ? '✅ yes' : '❌ failed') : '⏳ not verified';
    rows.push(
      `| ${consumer} ${row.consumer.version.number} | ${kind} | ${branchOf(row.consumer.version)} | product-service ${row.provider.version?.number ?? '-'} | ${verified} |`,
    );
  }
}

const lines = [
  '## Pact Broker: verification matrix',
  '',
  '| Consumer version | Contract | Consumer branch | Provider version | Verified |',
  '|---|---|---|---|---|',
  ...rows,
  '',
  'The ❌ rows are the breaking-change demos: a checkout-web feature branch that expects a response field and a warehouse-worker feature branch that expects an event field, both of which the provider does not send yet. Their can-i-deploy says no; the provider build stays green because the pacts are pending.',
];
console.log(lines.join('\n'));
