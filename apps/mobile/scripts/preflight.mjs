#!/usr/bin/env node
/**
 * Pre-archive check for release builds of the Breeze RMM mobile app.
 *
 * ⚠️ THIS SCRIPT IS NOT A GATE. Nothing invokes it — the mobile CI build
 * only compiles an unsigned Debug simulator app, and the real release path is
 * a human pressing Product → Archive in Xcode, which does not run it. That is
 * not a hypothetical weakness: this file's DSN check was correct for 90 days
 * while the breeze-mobile Sentry project recorded zero events, because nobody
 * ever ran it. A check that a human has to remember is not a check.
 *
 * The DSN and the API URL are therefore now enforced where they CANNOT be
 * skipped: `app.config.js` → `src/config/sentryDsn.js` and
 * `src/config/apiUrl.js`, evaluated by an expo-constants Xcode build phase on
 * every single build. Those two checks below are kept as a fast local echo of
 * the same failure, and the API URL one calls the very same rule function so
 * the two can never disagree — but neither is what protects a release any more.
 *
 * What this script is still uniquely worth running for is the auth token, which
 * has no equivalent build-time guard.
 *
 * Everything this guards is a SILENT failure: the app boots fine, passes review,
 * and only misbehaves in ways nobody can see from a TestFlight install.
 *
 *   - No Sentry DSN  → zero crash/error telemetry, and the app's many
 *     `captureMessage` calls for otherwise-invisible failures go nowhere.
 *     (Now also caught at build time; see above.)
 *   - localhost API  → every request fails on a real device.
 *     (Now also caught at build time; see above.)
 *
 * The Sentry auth token is the exception: a missing one is NOT silent, it fails
 * the Xcode Archive from inside a build phase. It is checked here anyway so the
 * problem surfaces in a terminal with a fixable message, rather than 10 minutes
 * into an archive as `error: sentry-cli`.
 *
 * Run before `expo prebuild` / Xcode Archive:  pnpm --filter breeze-mobile preflight
 *
 * Checks run only for release builds. Pass `--dev` (or set BREEZE_MOBILE_DEV=1)
 * to downgrade failures to warnings for a local build.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { resolveSentryDsn } from '../src/config/sentryDsn.js';

// The build gate's own rules, so this script and the thing that actually fails
// the build can never drift apart. CommonJS on the other side; Node resolves
// the named export through cjs-module-lexer.
import {
  ALLOW_PRIVATE_API_URL_VAR,
  describeApiUrlProblem,
} from '../src/config/apiUrl.js';

const isDev = process.argv.includes('--dev') || process.env.BREEZE_MOBILE_DEV === '1';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Parse dotenv syntax while preserving explicitly empty declarations. */
function readDotenv(name) {
  const path = resolve(projectRoot, name);
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

// Match Expo's dotenv precedence (highest priority last). Release preflight
// defaults to production even when invoked outside an Xcode build phase.
const mode = process.env.NODE_ENV || 'production';
const dotenvFiles = [
  '.env',
  `.env.${mode}`,
  ...(mode === 'test' ? [] : ['.env.local']),
  `.env.${mode}.local`,
];
const expoEnv = Object.assign({}, ...dotenvFiles.map(readDotenv));
// Sentry's credential file supplies build-only values; Expo and explicitly
// exported values take precedence, including empty strings.
const buildEnv = {
  ...readDotenv('.env.sentry-build-plugin'),
  ...expoEnv,
  ...process.env,
};
const env = (name) => buildEnv[name];

const uploadDisabled =
  env('SENTRY_DISABLE_AUTO_UPLOAD') === 'true' || env('SENTRY_ALLOW_FAILURE') === 'true';

/** @type {{ name: string, value: string | undefined, problem: (v: string | undefined) => string | null }[]} */
const checks = [
  {
    name: 'EXPO_PUBLIC_SENTRY_DSN',
    value: env('EXPO_PUBLIC_SENTRY_DSN'),
    problem: () => {
      try {
        // Preflight always validates Release readiness, sharing the build gate's
        // narrow telemetry opt-out without weakening the API URL check below.
        resolveSentryDsn({ ...buildEnv, CONFIGURATION: 'Release' });
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
  },
  {
    name: 'EXPO_PUBLIC_API_URL',
    value: env('EXPO_PUBLIC_API_URL'),
    problem: (v) =>
      describeApiUrlProblem(v, {
        allowPrivate: env(ALLOW_PRIVATE_API_URL_VAR) === '1',
      }),
  },
  {
    name: 'SENTRY_AUTH_TOKEN',
    value: env('SENTRY_AUTH_TOKEN'),
    problem: (v) => {
      if (v) return null;
      if (uploadDisabled) return null; // upload deliberately turned off
      return (
        'not found in the environment or .env.sentry-build-plugin — the Xcode ' +
        'Archive will fail in the "Bundle React Native code and images" phase. ' +
        'Copy .env.sentry-build-plugin.example and fill it in, or set ' +
        'SENTRY_DISABLE_AUTO_UPLOAD=true to build without symbolication'
      );
    },
  },
];

const failures = [];
for (const check of checks) {
  const problem = check.problem(check.value);
  if (problem) failures.push(`${check.name} ${problem}`);
}

if (failures.length === 0) {
  console.log('preflight: OK');
  process.exit(0);
}

const label = isDev ? 'warning' : 'ERROR';
for (const f of failures) console.error(`preflight ${label}: ${f}`);

if (isDev) {
  console.error('\npreflight: continuing anyway (--dev).');
  process.exit(0);
}

console.error(
  '\npreflight: refusing to build. Set the variables above (see .env.example), ' +
    'or pass --dev for a local build you do not intend to ship.'
);
process.exit(1);
