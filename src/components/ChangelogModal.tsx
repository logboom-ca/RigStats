import React, { useEffect } from 'react';
import { History, X } from 'lucide-react';
import { APP_VERSION, CHANGELOG_RELEASES, type ChangeCategory } from '../data/changelog';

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
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#181A18]/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Container */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="RigStats Version History and Changelog"
        className="relative z-10 w-full max-w-2xl max-h-[88dvh] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="w-5 h-5 text-[#C96F43] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                Version History &amp; Changelog
              </h2>
              <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                Current release: v{APP_VERSION} · {CHANGELOG_RELEASES.length}{' '}
                {CHANGELOG_RELEASES.length === 1 ? 'release' : 'releases'}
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
                    <span className={`font-mono text-xs font-semibold pt-0.5 ${CATEGORY_COLOR[item.category]}`}>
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
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 flex items-center justify-between gap-3 pb-safe">
          <span className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
            RigStats · Offline-First Vehicle Cost Tracker
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] sm:min-h-[36px] px-4 py-2 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-medium transition-colors shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
