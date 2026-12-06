export type ChangeCategory = 'Added' | 'Improved' | 'Fixed';

export interface ChangelogItem {
  category: ChangeCategory;
  text: string;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: ChangelogItem[];
}

export interface IndexedMigration {
  id: string;
  filename: string;
  description: string;
}

export interface IndexedGitCommit {
  sha: string;
  date: string;
  subject: string;
}

export interface BuildIndexMeta {
  builtAt: string;
  packageVersion: string;
  latestMigration: string | null;
  migrations: IndexedMigration[];
  gitSha: string | null;
  recentCommits: IndexedGitCommit[];
}
