import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Expense } from '../types';

interface ReceiptViewerModalProps {
  expense: Expense | null;
  onClose: () => void;
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({ expense, onClose }) => {
  const { loadReceiptForExpense } = useApp();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string>('');
  const [fileName, setFileName] = useState<string>('receipt');

  useEffect(() => {
    if (!expense) {
      setObjectUrl(null);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setObjectUrl(null);

    void loadReceiptForExpense(expense)
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.blob);
        setObjectUrl(createdUrl);
        setContentType(res.contentType);
        setFileName(res.fileName);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'Could not load receipt.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [expense, loadReceiptForExpense]);

  useEffect(() => {
    if (!expense) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expense, onClose]);

  if (!expense) return null;

  const isPdf = contentType.toLowerCase().includes('pdf') || fileName.toLowerCase().endsWith('.pdf');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Receipt Viewer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
              {expense.vendor || expense.brand || 'Archived Receipt'}
            </h2>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {expense.date} · ${expense.totalCost.toFixed(2)} {expense.currency || 'CAD'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {objectUrl && isPdf && (
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Tab
              </a>
            )}
            {objectUrl && (
              <a
                href={objectUrl}
                download={fileName}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt viewer"
              className="h-9 w-9 flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Viewer Surface */}
        <div className="flex-1 overflow-auto p-4 bg-[#EBE7DF]/60 dark:bg-[#181A18]/80 flex items-center justify-center min-h-[300px]">
          {loading && (
            <div className="flex flex-col items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
              <Loader2 className="w-6 h-6 animate-spin text-[#C96F43]" />
              <span>Loading archived receipt…</span>
            </div>
          )}

          {!loading && errorMsg && (
            <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-4 text-xs text-[#C96F43] max-w-md text-center">
              {errorMsg}
            </div>
          )}

          {!loading && !errorMsg && objectUrl && (
            isPdf ? (
              <div className="w-full h-[65vh] flex flex-col items-center justify-center gap-3">
                <iframe
                  src={objectUrl}
                  title={fileName}
                  className="w-full h-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-white"
                />
                <div className="flex items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  <FileText className="w-3.5 h-3.5 text-[#C96F43]" />
                  <span>
                    If the inline PDF preview is blocked by your browser, use{' '}
                    <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Open Tab</strong> or{' '}
                    <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Download</strong> above.
                  </span>
                </div>
              </div>
            ) : (
              <img
                src={objectUrl}
                alt={`Receipt for ${expense.vendor || expense.date}`}
                className="max-w-full max-h-[72vh] rounded-lg object-contain shadow-md border border-[#D4CEC2] dark:border-[#343A35]"
              />
            )
          )}
        </div>
      </div>
    </div>
  );
};
