import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2, Paperclip, Trash2, X } from 'lucide-react';
import { useRecords } from '../context/RecordsContext';
import { AccessibleModal } from './ui/AccessibleModal';
import type { Attachment, AttachmentEntityType, Expense } from '../types';

interface ReceiptViewerModalProps {
  expense?: Expense | null;
  entityType?: AttachmentEntityType;
  entityId?: string;
  title?: string;
  onDeleteAttachment?: (attachmentId: string) => Promise<void>;
  onClose: () => void;
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({
  expense = null,
  entityType,
  entityId,
  title,
  onDeleteAttachment,
  onClose,
}) => {
  const { getEntityAttachments, loadAttachmentFile, loadReceiptForExpense, deleteAttachment } =
    useRecords();

  const resolvedEntityType: AttachmentEntityType | null =
    entityType || (expense ? 'expense' : null);
  const resolvedEntityId: string | null = entityId || expense?.id || null;
  const isOpen = Boolean(resolvedEntityType && resolvedEntityId);

  const entityAttachments = useMemo<Attachment[]>(() => {
    if (!resolvedEntityType || !resolvedEntityId) return [];
    return getEntityAttachments(resolvedEntityType, resolvedEntityId);
  }, [resolvedEntityType, resolvedEntityId, getEntityAttachments]);

  const [selectedAttId, setSelectedAttId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string>('');
  const [fileName, setFileName] = useState<string>('attachment');

  const activeAttachment = useMemo(() => {
    if (entityAttachments.length === 0) return null;
    return entityAttachments.find((a) => a.id === selectedAttId) || entityAttachments[0];
  }, [entityAttachments, selectedAttId]);

  useEffect(() => {
    if (!isOpen) {
      setObjectUrl(null);
      setErrorMsg(null);
      setSelectedAttId(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setObjectUrl(null);

    const loadPromise = activeAttachment
      ? loadAttachmentFile(activeAttachment)
      : expense
      ? loadReceiptForExpense(expense)
      : Promise.reject(new Error('No attachments available for this record.'));

    void loadPromise
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.blob);
        setObjectUrl(createdUrl);
        setContentType(res.contentType);
        setFileName(res.fileName);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'Could not load attachment.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isOpen, activeAttachment, expense, loadAttachmentFile, loadReceiptForExpense]);

  const isPdf =
    contentType.toLowerCase().includes('pdf') || fileName.toLowerCase().endsWith('.pdf');
  const isVideo =
    contentType.toLowerCase().startsWith('video/') ||
    /\.(mp4|mov|webm)$/i.test(fileName.toLowerCase());

  const heading =
    title ||
    (expense ? expense.vendor || expense.brand || 'Archived Receipt' : 'Attached Documents');

  const handleDeleteCurrent = async () => {
    if (!activeAttachment) return;
    const handler = onDeleteAttachment || deleteAttachment;
    await handler(activeAttachment.id);
    if (entityAttachments.length <= 1) {
      onClose();
    } else {
      setSelectedAttId(null);
    }
  };

  return (
    <AccessibleModal
      open={isOpen}
      onClose={onClose}
      labelledBy="receipt-viewer-title"
      panelClassName="w-full max-w-3xl max-h-[90dvh] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 sm:px-5 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <h2
            id="receipt-viewer-title"
            className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
          >
            {heading}
          </h2>
          <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] truncate">
            {expense
              ? `${expense.date} · $${expense.totalCost.toFixed(2)} ${expense.currency || 'CAD'}`
              : `${entityAttachments.length} attachment${entityAttachments.length === 1 ? '' : 's'}`}
          </p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {activeAttachment && (
            <button
              type="button"
              onClick={() => void handleDeleteCurrent()}
              aria-label="Delete attachment"
              title="Delete attachment"
              className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:border-[#C96F43]"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {objectUrl && isPdf && (
            <a
              href={objectUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Open Tab</span>
            </a>
          )}
          {objectUrl && (
            <a
              href={objectUrl}
              download={fileName}
              aria-label="Download attachment"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Download</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document viewer"
            className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Multi-File Switcher Strip */}
      {entityAttachments.length > 1 && (
        <div className="px-4 py-2 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 flex items-center gap-1.5 overflow-x-auto">
          {entityAttachments.map((att, idx) => {
            const selected = activeAttachment?.id === att.id;
            return (
              <button
                key={att.id}
                type="button"
                onClick={() => setSelectedAttId(att.id)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'bg-[#C96F43] text-white'
                    : 'bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                <Paperclip className="w-3 h-3 shrink-0" />
                <span className="max-w-[160px] truncate">{att.fileName || `File ${idx + 1}`}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Viewer Surface */}
      <div className="flex-1 overflow-auto p-4 bg-[#EBE7DF]/60 dark:bg-[#181A18]/80 flex flex-col items-center justify-center gap-3 min-h-[300px]">
        {activeAttachment?.uploadError && (
          <div
            role="alert"
            className="w-full max-w-2xl rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#C96F43]"
          >
            <span className="font-semibold">Not synced to cloud:</span>{' '}
            {activeAttachment.uploadError} Delete and re-attach a supported file.
          </div>
        )}

        {loading && (
          <div className="flex flex-col items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
            <Loader2 className="w-6 h-6 animate-spin text-[#C96F43]" />
            <span>Loading document…</span>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-4 text-xs text-[#C96F43] max-w-md text-center">
            {errorMsg}
          </div>
        )}

        {!loading &&
          !errorMsg &&
          objectUrl &&
          (isPdf ? (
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
          ) : isVideo ? (
            <video
              src={objectUrl}
              controls
              playsInline
              className="max-w-full max-h-[72vh] rounded-lg shadow-md border border-[#D4CEC2] dark:border-[#343A35] bg-black"
            />
          ) : (
            <img
              src={objectUrl}
              alt={fileName}
              className="max-w-full max-h-[72vh] rounded-lg object-contain shadow-md border border-[#D4CEC2] dark:border-[#343A35]"
            />
          ))}
      </div>
    </AccessibleModal>
  );
};
