import React, { Suspense, lazy, useRef } from 'react';
import { Camera, FileText, FileUp, Loader2, Paperclip, Sparkles, X } from 'lucide-react';
import { ViewLoadingSkeleton } from '../../components/ViewLoadingSkeleton';
import type { PreparedReceiptFile } from '../../utils/receiptMedia';
import type { Expense, ScannedReceiptData } from '../../types';

const ReceiptReviewDrawer = lazy(() =>
  import('../../components/ReceiptReviewDrawer').then((m) => ({ default: m.ReceiptReviewDrawer }))
);

interface ReceiptScanBarProps {
  canAiScan: boolean;
  scanningReceipt: boolean;
  scanError: string | null;
  onReceiptSelected: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

export const ReceiptScanBar: React.FC<ReceiptScanBarProps> = ({
  canAiScan,
  scanningReceipt,
  scanError,
  onReceiptSelected,
}) => {
  const snapInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/65 dark:bg-[#181A18]/65 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          <Sparkles className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
          <span>Scan or Attach Receipt (Photo / PDF)</span>
        </div>
        <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
          {canAiScan ? 'AI Review & Approve' : 'Offline / Manual Attach'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <input
          ref={snapInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onReceiptSelected}
          className="hidden"
        />
        <input
          ref={importInputRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={onReceiptSelected}
          className="hidden"
        />
        <button
          type="button"
          disabled={scanningReceipt}
          onClick={() => snapInputRef.current?.click()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
        >
          {scanningReceipt ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <Camera className="w-4 h-4 shrink-0" />
          )}
          <span>{scanningReceipt ? 'Scanning…' : 'Snap Receipt'}</span>
        </button>
        <button
          type="button"
          disabled={scanningReceipt}
          onClick={() => importInputRef.current?.click()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#87968D] disabled:opacity-60 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
        >
          <FileUp className="w-4 h-4 text-[#87968D] shrink-0" />
          <span>Import Photo / PDF</span>
        </button>
      </div>

      {scanError && (
        <p className="text-xs font-medium text-[#C96F43]" role="alert">
          {scanError}
        </p>
      )}
    </div>
  );
};

interface ReceiptAttachmentSectionProps {
  initialExpense?: Expense | null;
  existingAttachmentCount: number;
  manualAttachments: PreparedReceiptFile[];
  onManualAttachmentChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveManualAttachment: (idx: number) => void;
  reviewOpen: boolean;
  reviewFile: PreparedReceiptFile | null;
  reviewExtracted: ScannedReceiptData | null;
  reviewScanMode: 'ai' | 'manual';
  reviewNotice: string | null;
  vehicleId: string;
  onCloseReview: () => void;
  onReviewSaved?: () => void;
  onApplyToForm?: (extracted: ScannedReceiptData, file: PreparedReceiptFile | null) => void;
}

export const ReceiptAttachmentSection: React.FC<ReceiptAttachmentSectionProps> = ({
  initialExpense,
  existingAttachmentCount,
  manualAttachments,
  onManualAttachmentChange,
  onRemoveManualAttachment,
  reviewOpen,
  reviewFile,
  reviewExtracted,
  reviewScanMode,
  reviewNotice,
  vehicleId,
  onCloseReview,
  onReviewSaved,
  onApplyToForm,
}) => {
  const manualAttachInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <>
      <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <input
            ref={manualAttachInputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            onChange={onManualAttachmentChange}
            className="hidden"
          />
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <Paperclip className="w-4 h-4 text-[#87968D] shrink-0" />
            <span className="truncate text-[#1A1D1A] dark:text-[#F2EFE9]">
              {manualAttachments.length > 0
                ? `${manualAttachments.length} new file${
                    manualAttachments.length === 1 ? '' : 's'
                  } queued`
                : existingAttachmentCount > 0 ||
                  initialExpense?.receiptKey ||
                  initialExpense?.hasLocalReceipt
                ? `${Math.max(1, existingAttachmentCount)} file${
                    existingAttachmentCount > 1 ? 's' : ''
                  } attached (add more below)`
                : 'Attach photos or PDF invoices without AI scan (optional)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => manualAttachInputRef.current?.click()}
            className="min-h-[44px] sm:min-h-[34px] px-3 sm:px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs sm:text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] shrink-0"
          >
            Add Files
          </button>
        </div>

        {manualAttachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
            {manualAttachments.map((att, idx) => (
              <span
                key={`${att.fileName}-${idx}`}
                className="inline-flex items-center gap-1.5 max-w-full rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 py-1 text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                {att.isPdf ? (
                  <FileText className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                )}
                <span className="truncate max-w-[180px]">{att.fileName}</span>
                <button
                  type="button"
                  onClick={() => onRemoveManualAttachment(idx)}
                  aria-label={`Remove ${att.fileName}`}
                  className="min-h-[28px] min-w-[28px] flex items-center justify-center text-[#555B55] hover:text-[#C96F43]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Mandatory Human-in-the-Loop Receipt Review & Approve Drawer (loaded on demand) */}
      {reviewOpen && (
        <Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
          <ReceiptReviewDrawer
            open={reviewOpen}
            preparedFile={reviewFile}
            extracted={reviewExtracted}
            scanMode={reviewScanMode}
            scanNotice={reviewNotice}
            defaultVehicleId={vehicleId}
            onClose={onCloseReview}
            onSaved={onReviewSaved}
            onApplyToForm={onApplyToForm}
          />
        </Suspense>
      )}
    </>
  );
};
