// Runs once before the test files: deletes the old pact file, because Pact merges new interactions into an
// existing file, so an interaction removed from the tests would otherwise stay in the contract.
import { rmSync } from 'node:fs';
import path from 'node:path';
import { PACT_DIR, PACT_FILE } from './pactSetup.js';

/** Vitest calls this once before all test files. */
export default function setup(): void {
  rmSync(path.join(PACT_DIR, PACT_FILE), { force: true });
}
