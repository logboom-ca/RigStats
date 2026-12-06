import type { BuildIndexMeta, ChangelogRelease } from './releases/types';

export type {
  BuildIndexMeta,
  ChangeCategory,
  ChangelogItem,
  ChangelogRelease,
  IndexedGitCommit,
  IndexedMigration,
} from './releases/types';

interface ReleaseModule {
  RELEASE?: ChangelogRelease;
  RELEASES?: ChangelogRelease[];
  default?: ChangelogRelease | ChangelogRelease[];
}

declare const __RIGSTATS_BUILD_META__: BuildIndexMeta | undefined;

export function parseSemver(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function compareSemverDesc(a: string, b: string): number {
  const [aMaj, aMin, aPatch] = parseSemver(a);
  const [bMaj, bMin, bPatch] = parseSemver(b);
  if (bMaj !== aMaj) return bMaj - aMaj;
  if (bMin !== aMin) return bMin - aMin;
  return bPatch - aPatch;
}

const releaseModules = import.meta.glob<ReleaseModule>(
  ['./releases/*.ts', '!./releases/types.ts', '!./releases/*.test.ts'],
  { eager: true },
);

function collectAndSortReleases(): ChangelogRelease[] {
  const seen = new Set<string>();
  const collected: ChangelogRelease[] = [];

  const pushRelease = (entry: ChangelogRelease | undefined) => {
    if (!entry || !entry.version || seen.has(entry.version)) return;
    seen.add(entry.version);
    collected.push(entry);
  };

  for (const mod of Object.values(releaseModules)) {
    if (mod.RELEASE) pushRelease(mod.RELEASE);
    if (Array.isArray(mod.RELEASES)) {
      for (const item of mod.RELEASES) pushRelease(item);
    }
    if (Array.isArray(mod.default)) {
      for (const item of mod.default) pushRelease(item);
    } else if (mod.default && typeof mod.default === 'object') {
      pushRelease(mod.default);
    }
  }

  return collected.sort((a, b) => compareSemverDesc(a.version, b.version));
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = collectAndSortReleases();

export const LATEST_RELEASE: ChangelogRelease = CHANGELOG_RELEASES[0];
export const APP_VERSION: string = LATEST_RELEASE.version;

const FALLBACK_BUILD_META: BuildIndexMeta = {
  builtAt: LATEST_RELEASE.date,
  packageVersion: APP_VERSION,
  latestMigration: null,
  migrations: [],
  gitSha: null,
  recentCommits: [],
};

export const BUILD_INDEX_META: BuildIndexMeta =
  typeof __RIGSTATS_BUILD_META__ !== 'undefined' && __RIGSTATS_BUILD_META__
    ? __RIGSTATS_BUILD_META__
    : FALLBACK_BUILD_META;
