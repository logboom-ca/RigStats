import React, { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled]):not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
    const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    return true;
  });
}

export interface AccessibleModalProps {
  open: boolean;
  onClose?: () => void;
  labelledBy?: string;
  describedBy?: string;
  ariaLabel?: string;
  /** Whether Escape key and backdrop clicks dismiss the modal. Defaults to true. */
  dismissible?: boolean;
  /** Optional ref to focus when the modal opens instead of the first focusable element. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** Extra classes for the outer overlay wrapper. */
  overlayClassName?: string;
  /** Extra classes for the dialog panel container. */
  panelClassName?: string;
  /** Alignment mode: centered modal (default) or right-hand drawer. */
  variant?: 'modal' | 'drawer';
  children: React.ReactNode;
}

/**
 * Reusable accessible dialog wrapper implementing WAI-ARIA Dialog (Modal) pattern:
 * - role="dialog", aria-modal="true", aria-labelledby / aria-label
 * - Escape key & backdrop click dismissal (when dismissible)
 * - Tab / Shift+Tab focus trap within modal descendants
 * - Body scroll lock while mounted & open
 * - Automatic focus restoration to triggering element upon close
 */
export const AccessibleModal: React.FC<AccessibleModalProps> = ({
  open,
  onClose,
  labelledBy,
  describedBy,
  ariaLabel,
  dismissible = true,
  initialFocusRef,
  overlayClassName,
  panelClassName = '',
  variant = 'modal',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    previousFocusRef.current = previouslyFocused;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus initial element inside the modal on next animation frame so children are mounted
    const focusTimer = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (initialFocusRef?.current && panel.contains(initialFocusRef.current)) {
        initialFocusRef.current.focus();
        return;
      }
      const focusables = getFocusableElements(panel);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        panel.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dismissible && onCloseRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          e.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !panel.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panel.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevOverflow;

      // Restore focus to the element that triggered the modal if still connected in DOM
      const returnTarget = previousFocusRef.current;
      if (returnTarget && returnTarget.isConnected && typeof returnTarget.focus === 'function') {
        window.requestAnimationFrame(() => {
          if (returnTarget.isConnected) {
            returnTarget.focus();
          }
        });
      }
    };
  }, [open, dismissible, initialFocusRef]);

  if (!open) return null;

  const defaultOverlay =
    variant === 'drawer'
      ? 'fixed inset-0 z-50 flex justify-end'
      : 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4';

  const handleBackdropClick = () => {
    if (dismissible && onClose) {
      onClose();
    }
  };

  return (
    <div className={overlayClassName || defaultOverlay}>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#181A18]/65 backdrop-blur-xs"
        onClick={handleBackdropClick}
        aria-hidden="true"
      />

      {/* Dialog Surface */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-label={!labelledBy ? ariaLabel : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 focus:outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
};
