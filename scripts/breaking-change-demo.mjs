// What happens when a consumer expects something the provider does not offer yet.
// Run `npm run contract` first, so main and production are already in the broker. Two scenarios, one per contract:
//
//   npm run demo:breaking         http:  on feature/discounts, checkout-web starts reading "discountPercent" from
//                                        GET /products/{id}, which product-service does not send yet
//   npm run demo:breaking:event   event: on feature/pick-zones, warehouse-worker starts reading "pickZone" from the
//                                        StockReserved event, which product-service does not publish yet
//
// Both follow the same story:
//   1. the consumer's tests pass (they run against what the contract says: Pact's mock server or example message)
//   2. the new contract is published from the feature branch
//   3. the provider's normal build verifies it as a WIP/PENDING pact: the verification FAILS, but the provider's
//      build stays green, so a consumer's unfinished feature never blocks the provider team
//   4. can-i-deploy for the consumer's feature version says NO: the failed verification is recorded
//
// The script itself succeeds only if step 4 really says no, and says it because the verification failed.
import path from 'node:path';
import {
  BROKER_URL,
  ROOT,
  ensureEnvironment,
  gitBranch,
  gitVersion,
  mavenProvider,
  pactBroker,
  run,
  step,
  verificationResult,
} from './lib.mjs';

/** One breaking consumer feature per contract; the feature's test runs only when its flag is set. */
const SCENARIOS = {
  http: {
    consumer: 'checkout-web',
    branch: 'feature/discounts',
    flag: 'PACT_DISCOUNTS',
    expectation: 'a discountPercent field in GET /products/{id}',
  },
  event: {
    consumer: 'warehouse-worker',
    branch: 'feature/pick-zones',
    flag: 'PACT_PICK_ZONES',
    expectation: 'a pickZone field in the StockReserved event',
  },
};

const name = process.argv[2] ?? 'http';
const scenario = SCENARIOS[name];
if (!scenario) {
  console.error(`Unknown scenario "${name}"; use one of: ${Object.keys(SCENARIOS).join(', ')}`);
  process.exit(2);
}
const { consumer, branch, flag, expectation } = scenario;
const consumerDir = path.join(ROOT, consumer);
const providerVersion = gitVersion();
const consumerVersion = `${providerVersion}-${branch.replace('feature/', '')}`;

step(`1. ${consumer} on ${branch}: tests including the new expectation (${expectation})`);
run('npm', ['test'], { cwd: consumerDir, env: { [flag]: '1' } });

step('2. Publish the feature-branch contract');
// Only this consumer's contract: the other consumer is not part of this feature branch.
pactBroker([
  'publish',
  `pacts/${consumer}-product-service.json`,
  '--consumer-app-version',
  consumerVersion,
  '--branch',
  branch,
]);

step('3. Provider build on main verifies it as a pending (WIP) pact: fails, but does not break the build');
mavenProvider(['test'], {
  PACT_BROKER_BASE_URL: BROKER_URL,
  PACT_PUBLISH_RESULTS: 'true',
  PROVIDER_VERSION: providerVersion,
  PROVIDER_BRANCH: gitBranch(),
});

step(`4. Can ${consumer} ${consumerVersion} go to production? (expected: no)`);
await ensureEnvironment('production');
const exitCode = pactBroker(
  ['can-i-deploy', '--pacticipant', consumer, '--version', consumerVersion, '--to-environment', 'production'],
  { allowFailure: true },
);

// Clean up: the next normal run must not see the feature's interaction in pacts/.
step('5. Rewrite the pact file without the feature');
run('npm', ['test'], { cwd: consumerDir });

if (exitCode === 0) {
  console.error('\nUnexpected: can-i-deploy allowed a contract the provider does not fulfil.');
  process.exit(1);
}
// A "no" for another reason (no environment, no verification at all) would prove nothing.
if ((await verificationResult(consumer, consumerVersion)) !== false) {
  console.error('\nUnexpected: can-i-deploy said no, but not because the feature version failed verification.');
  process.exit(1);
}
console.log(`\nAs expected: the provider stayed green, and can-i-deploy blocked ${consumer}'s feature version.`);
