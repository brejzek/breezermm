import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const fixtures: string[] = [];
const dsn = 'https://abc123@o123.ingest.sentry.io/456';

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true });
});

function run(files: Record<string, string>, overrides: Record<string, string> = {}) {
  const fixture = mkdtempSync(resolve(tmpdir(), 'breeze-preflight-'));
  fixtures.push(fixture);
  mkdirSync(resolve(fixture, 'scripts'));
  mkdirSync(resolve(fixture, 'src/config'), { recursive: true });
  cpSync(resolve(process.cwd(), 'scripts/preflight.mjs'), resolve(fixture, 'scripts/preflight.mjs'));
  for (const file of ['apiUrl.js', 'sentryDsn.js', 'releaseBuild.js']) {
    cpSync(resolve(process.cwd(), 'src/config', file), resolve(fixture, 'src/config', file));
  }
  for (const [name, content] of Object.entries(files)) writeFileSync(resolve(fixture, name), content);
  // Never inherit a developer's DSN, credentials, or bypass flags into fixtures.
  const env = { PATH: process.env.PATH, NODE_ENV: 'production' as const, ...overrides };
  const result = spawnSync(process.execPath, ['scripts/preflight.mjs'], {
    cwd: fixture,
    env,
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

const base = 'EXPO_PUBLIC_API_URL=https://us.2breeze.app\nSENTRY_DISABLE_AUTO_UPLOAD=true\n';
const optOut = 'BREEZE_MOBILE_ALLOW_NO_SENTRY=1\n';

describe('Release preflight CLI', () => {
  it('accepts the deliberate telemetry opt-out from .env.local', () => {
    const result = run({ '.env': base, '.env.local': optOut });
    expect(result.status).toBe(0);
    expect(result.output).toContain('preflight: OK');
    expect(result.output).toContain('crash and error reporting disabled');
  });

  it('rejects missing DSN without the narrow opt-out', () => {
    const result = run({ '.env': base });
    expect(result.status).toBe(1);
    expect(result.output).toContain('EXPO_PUBLIC_SENTRY_DSN');
  });

  it('continues rejecting an unusable API URL with telemetry opted out', () => {
    const result = run({ '.env': base + optOut }, { EXPO_PUBLIC_API_URL: 'http://localhost:3001' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('the phone itself');
  });

  it('requires upload credentials unless uploads are explicitly disabled', () => {
    const result = run({ '.env': base + optOut }, { SENTRY_DISABLE_AUTO_UPLOAD: '' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('SENTRY_AUTH_TOKEN');
  });

  it('allows an empty .env.local DSN to clear the inherited file value', () => {
    const result = run({ '.env': base + `EXPO_PUBLIC_SENTRY_DSN=${dsn}\n`, '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=\n' + optOut });
    expect(result.status).toBe(0);
    expect(result.output).toContain('crash and error reporting disabled');
  });

  it('uses production-specific local values at highest file priority by default', () => {
    const result = run({
      '.env': base,
      '.env.production': 'EXPO_PUBLIC_API_URL=http://localhost:3001\n',
      '.env.local': optOut,
      '.env.production.local': 'EXPO_PUBLIC_API_URL=https://us.2breeze.app\n',
    });
    expect(result.status).toBe(0);
  });

  it('preserves empty process overrides over valid file values', () => {
    const result = run({ '.env': base + `EXPO_PUBLIC_SENTRY_DSN=${dsn}\n` }, { EXPO_PUBLIC_SENTRY_DSN: '' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('EXPO_PUBLIC_SENTRY_DSN is not set');
  });

  it('lets process values override local file opt-outs', () => {
    const result = run({ '.env': base, '.env.local': optOut }, { BREEZE_MOBILE_ALLOW_NO_SENTRY: '' });
    expect(result.status).toBe(1);
  });
});
