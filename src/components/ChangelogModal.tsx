import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Database, GitCommitHorizontal, History, X } from 'lucide-react';
import {
  APP_VERSION,
  BUILD_INDEX_META,
  CHANGELOG_RELEASES,
  type ChangeCategory,
} from '../data/changelog';
import { AccessibleModal } from './ui/AccessibleModal';

interface ChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_COLOR: Record<ChangeCategory, string> = {
  Added: 'text-[#87968D]',
  Improved: 'text-[#C96F43]',
  Fixed: 'text-[#5C6B63] dark:text-[#A89F91]',
};

export const ChangelogModal: React.FC<ChangelogModalProps> = ({ open, onClose }) => {
  const [showBuildIndex, setShowBuildIndex] = useState(false);

  const hasAutoIndexData =
    BUILD_INDEX_META.migrations.length > 0 || BUILD_INDEX_META.recentCommits.length > 0;

  return (
    <AccessibleModal
      open={open}
      onClose={onClose}
      labelledBy="changelog-modal-title"
      panelClassName="w-full max-w-2xl max-h-[88dvh] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
        <div className="flex items-center gap-2.5 min-w-0">
          <History className="w-5 h-5 text-[#C96F43] shrink-0" />
          <div className="min-w-0">
            <h2
              id="changelog-modal-title"
              className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
            >
              Version History &amp; Changelog
            </h2>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              Current release: v{APP_VERSION} · {CHANGELOG_RELEASES.length}{' '}
              {CHANGELOG_RELEASES.length === 1 ? 'release' : 'releases'}
              {BUILD_INDEX_META.latestMigration ? ` · Schema #${BUILD_INDEX_META.latestMigration}` : ''}
              {BUILD_INDEX_META.gitSha ? ` · ${BUILD_INDEX_META.gitSha}` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close version history"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Releases Timeline */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
        {CHANGELOG_RELEASES.map((release, idx) => (
          <article key={release.version} className={idx === 0 ? 'pb-6' : 'py-6'}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#C96F43]">
                  v{release.version}
                </span>
                <h3 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {release.title}
                </h3>
              </div>
              <time className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                {release.date}
              </time>
            </div>

            <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-1.5 leading-relaxed">
              {release.summary}
            </p>

            <ul className="mt-4 space-y-2.5">
              {release.changes.map((item, itemIdx) => (
                <li
                  key={itemIdx}
                  className="grid grid-cols-[62px_1fr] sm:grid-cols-[68px_1fr] gap-2 text-xs sm:text-sm"
                >
                  <span
                    className={`font-mono text-xs font-semibold pt-0.5 ${CATEGORY_COLOR[item.category]}`}
                  >
                    {item.category}
                  </span>
                  <span className="text-[#1A1D1A] dark:text-[#F2EFE9] leading-relaxed">
                    {item.text}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))}

        {/* Auto-Indexed Schema & Build Log */}
        {hasAutoIndexData && (
          <section className="pt-5 pb-2">
            <button
              type="button"
              onClick={() => setShowBuildIndex((prev) => !prev)}
              aria-expanded={showBuildIndex}
              className="w-full flex items-center justify-between gap-2 text-left py-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
            >
              <span className="flex items-center gap-2">
                {showBuildIndex ? (
                  <ChevronDown className="w-4 h-4 text-[#C96F43] shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-[#C96F43] shrink-0" />
                )}
                <span>
                  Auto-Indexed Schema &amp; Build Log ({BUILD_INDEX_META.migrations.length} D1{' '}
                  {BUILD_INDEX_META.migrations.length === 1 ? 'migration' : 'migrations'}
                  {BUILD_INDEX_META.recentCommits.length > 0
                    ? ` · ${BUILD_INDEX_META.recentCommits.length} recent commits`
                    : ''}
                  )
                </span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Built {BUILD_INDEX_META.builtAt}
              </span>
            </button>

            {showBuildIndex && (
              <div className="mt-3 space-y-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#1E211F]/60 p-3.5">
                {BUILD_INDEX_META.migrations.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0] mb-2">
                      <Database className="w-3.5 h-3.5 text-[#87968D]" />
                      <span>Cloudflare D1 Migrations</span>
                    </div>
                    <ul className="space-y-1.5">
                      {[...BUILD_INDEX_META.migrations].reverse().map((mig) => (
                        <li
                          key={mig.filename}
                          className="grid grid-cols-[50px_1fr] gap-2 text-xs leading-snug"
                        >
                          <span className="font-mono font-semibold tabular-nums text-[#C96F43]">
                            #{mig.id}
                          </span>
                          <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                            <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0] mr-1.5">
                              {mig.filename}
                            </span>
                            {mig.description}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {BUILD_INDEX_META.recentCommits.length > 0 && (
                  <div className="pt-3 border-t border-[#D4CEC2] dark:border-[#343A35]">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0] mb-2">
                      <GitCommitHorizontal className="w-3.5 h-3.5 text-[#C96F43]" />
                      <span>Recent Build Commits</span>
                    </div>
                    <ul className="space-y-1.5">
                      {BUILD_INDEX_META.recentCommits.map((commit) => (
                        <li
                          key={commit.sha}
                          className="grid grid-cols-[62px_78px_1fr] gap-2 text-xs leading-snug"
                        >
                          <span className="font-mono text-[11px] text-[#C96F43]">{commit.sha}</span>
                          <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {commit.date}
                          </span>
                          <span className="text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {commit.subject}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 flex items-center justify-between gap-3 pb-safe">
        <span className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
          RigStats · Self-Indexed Release &amp; Schema History
        </span>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-medium transition-colors shrink-0"
        >
          Close
        </button>
      </div>
    </AccessibleModal>
  );
};
