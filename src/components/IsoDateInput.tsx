import React, { useRef } from 'react';
import { Calendar } from 'lucide-react';

interface IsoDateInputProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  required?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  compact?: boolean;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarIsoDate(val: string): boolean {
  if (!ISO_DATE_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Locale-independent YYYY-MM-DD date input with a native calendar picker button.
 * Guarantees `yyyy-mm-dd` display across all browsers/OS locales while preserving
 * one-tap 44x44px native calendar selection on mobile and desktop.
 */
export const IsoDateInput: React.FC<IsoDateInputProps> = ({
  value,
  onChange,
  id,
  required = false,
  min,
  max,
  placeholder = 'yyyy-mm-dd',
  className = '',
  ariaLabel = 'Date (yyyy-mm-dd)',
  compact = false,
}) => {
  const pickerRef = useRef<HTMLInputElement>(null);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const isDeleting = raw.length < value.length;

    // Normalize slashes to hyphens and strip non-date characters
    let cleaned = raw.replace(/\//g, '-').replace(/[^0-9-]/g, '');

    // Auto-insert hyphens on forward digit typing (e.g. 20261126 -> 2026-11-26)
    if (!isDeleting) {
      const digitsOnly = cleaned.replace(/-/g, '');
      if (!cleaned.includes('-') && digitsOnly.length > 4) {
        if (digitsOnly.length <= 6) {
          cleaned = `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}`;
        } else {
          cleaned = `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4, 6)}-${digitsOnly.slice(6, 8)}`;
        }
      } else if (/^\d{4}$/.test(cleaned)) {
        cleaned = `${cleaned}-`;
      } else if (/^\d{4}-\d{2}$/.test(cleaned)) {
        cleaned = `${cleaned}-`;
      }
    }

    onChange(cleaned.slice(0, 10));
  };

  const handleOpenPicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      } else {
        el.focus();
      }
    } catch {
      el.focus();
    }
  };

  const hasValue = value.trim().length > 0;
  const isInvalid = hasValue && value.length === 10 && !isValidCalendarIsoDate(value);

  return (
    <div className="relative flex items-center w-full min-w-0">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        required={required}
        maxLength={10}
        pattern="\d{4}-\d{2}-\d{2}"
        title="Enter date in yyyy-mm-dd format (e.g. 2026-11-26)"
        aria-label={ariaLabel}
        aria-invalid={isInvalid || undefined}
        placeholder={placeholder}
        value={value}
        onChange={handleTextChange}
        className={`${className} min-h-[44px] sm:min-h-0 font-mono tabular-nums pl-2.5 sm:pl-3 ${
          compact ? 'pr-9 sm:pr-9' : 'pr-9 sm:pr-10'
        } ${isInvalid ? 'border-[#C96F43]! ring-1 ring-[#C96F43]/40' : ''}`}
      />

      <div
        className={`absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF]/70 dark:hover:bg-[#343A35]/70 transition-colors min-w-[36px] min-h-[44px] ${
          compact ? 'sm:min-w-[32px] sm:min-h-[32px] sm:right-1' : 'sm:min-w-[36px] sm:min-h-[36px] sm:right-1'
        }`}
        title="Pick date from calendar"
      >
        <Calendar
          className={
            compact ? 'w-4 h-4 sm:w-3.5 sm:h-3.5 pointer-events-none' : 'w-4 h-4 pointer-events-none'
          }
        />
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-label={`Open calendar picker for ${ariaLabel}`}
          value={isValidCalendarIsoDate(value) ? value : ''}
          min={min}
          max={max}
          onClick={handleOpenPicker}
          onChange={(e) => {
            if (e.target.value) {
              onChange(e.target.value);
            }
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
};
