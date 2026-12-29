import { useEffect, useRef } from 'react';
import type { UssdInputMode } from '../engine/ussdEngine.types';

interface USSDInputProps {
  value: string;
  inputMode: UssdInputMode;
  maxLength?: number;
  focusKey?: string;
  onChange: (nextValue: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}

export function USSDInput({
  value,
  inputMode,
  maxLength,
  focusKey,
  onChange,
  onSubmit,
  disabled = false,
}: USSDInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inputMode !== 'none') {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [inputMode, focusKey]);

  if (inputMode === 'none') {
    return null;
  }

  const isPin = inputMode === 'pin';
  const htmlInputMode =
    inputMode === 'decimal'
      ? 'decimal'
      : inputMode === 'numeric' || isPin
        ? 'numeric'
        : 'text';
  const effectiveMaxLength = maxLength ?? (isPin ? 4 : 64);

  return (
    <div className="mt-3">
      <input
        ref={inputRef}
        type={isPin ? 'password' : 'text'}
        inputMode={htmlInputMode}
        value={value}
        disabled={disabled}
        maxLength={effectiveMaxLength}
        aria-label={isPin ? 'Mobile Banking PIN input' : 'USSD response input'}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          const next = isPin
            ? e.target.value.replace(/\D/g, '').slice(0, effectiveMaxLength)
            : e.target.value.slice(0, effectiveMaxLength);
          onChange(next);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSubmit();
          }
        }}
        className="w-full bg-transparent border-b-[1.5px] border-neutral-300 focus:border-white py-1 text-[15px] text-white caret-[#5e97f6] placeholder:text-neutral-500 focus:outline-none transition-colors"
      />
    </div>
  );
}
