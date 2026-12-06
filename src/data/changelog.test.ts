import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  CHANGELOG_RELEASES,
  LATEST_RELEASE,
  compareSemverDesc,
} from './changelog';

describe('Self-indexing changelog integrity', () => {
  it('auto-indexes all release files in strict descending semver order with unique versions', () => {
    expect(CHANGELOG_RELEASES.length).toBeGreaterThanOrEqual(15);
    expect(LATEST_RELEASE).toBe(CHANGELOG_RELEASES[0]);
    expect(APP_VERSION).toBe(LATEST_RELEASE.version);

    const seen = new Set<string>();
    for (let i = 0; i < CHANGELOG_RELEASES.length; i += 1) {
      const release = CHANGELOG_RELEASES[i];
      expect(seen.has(release.version)).toBe(false);
      seen.add(release.version);
      expect(release.changes.length).toBeGreaterThan(0);
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (i > 0) {
        expect(compareSemverDesc(CHANGELOG_RELEASES[i - 1].version, release.version)).toBeLessThan(
          0,
        );
      }
    }
  });

  it('keeps package.json version synchronized with APP_VERSION', () => {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version: string };
    expect(pkg.version).toBe(APP_VERSION);
  });

  it('documents every additive D1 migration (0002+) in the changelog so releases cannot drift', () => {
    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    const additiveMigrations = fs
      .readdirSync(migrationsDir)
      .filter((f) => /^\d+_.*\.sql$/i.test(f) && !f.startsWith('0001_'))
      .sort();

    const fullChangelogText = CHANGELOG_RELEASES.map(
      (r) => `${r.title} ${r.summary} ${r.changes.map((c) => c.text).join(' ')}`,
    ).join('\n');

    for (const filename of additiveMigrations) {
      expect(
        fullChangelogText,
        `Missing changelog entry referencing migration ${filename}`,
      ).toContain(filename);
    }
  });
});
