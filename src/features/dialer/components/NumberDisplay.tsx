interface NumberDisplayProps {
  value: string;
  hint?: string | null;
}

export function NumberDisplay({ value, hint }: NumberDisplayProps) {
  const sizeClass =
    value.length > 14
      ? 'text-xl min-[360px]:text-2xl'
      : value.length > 10
        ? 'text-2xl min-[360px]:text-3xl'
        : 'text-[30px] min-[360px]:text-[36px]';

  return (
    <div className="flex-1 min-h-[54px] min-[360px]:min-h-[76px] [@media(max-height:620px)]:min-h-[44px] flex flex-col items-center justify-end px-5 pb-2 min-[360px]:pb-4 select-none">
      <div
        aria-live="polite"
        aria-label={value ? `Dialed number ${value}` : 'No number dialed'}
        className={`w-full text-center font-normal tracking-wide text-white tabular-nums truncate transition-all duration-150 min-h-[42px] min-[360px]:min-h-[50px] flex items-center justify-center ${sizeClass}`}
      >
        <span>{value}</span>
        {value && (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block w-[1.5px] h-7 min-[360px]:h-8 bg-cbe-callGreen/90 align-middle"
          />
        )}
      </div>
      <div className="h-5 mt-0.5 flex items-center justify-center">
        {hint && (
          <p className="text-xs text-neutral-400 text-center truncate max-w-full">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
