interface USSDActionButtonsProps {
  isTerminal?: boolean;
  isSubmitting?: boolean;
  onCancel: () => void;
  onSend: () => void;
}

export function USSDActionButtons({
  isTerminal = false,
  isSubmitting = false,
  onCancel,
  onSend,
}: USSDActionButtonsProps) {
  if (isTerminal) {
    return (
      <div className="mt-5 flex justify-center">
        <button
          type="button"
          onClick={onCancel}
          className="px-10 py-2 rounded-full text-sm font-medium text-neutral-100 hover:bg-neutral-700/60 active:bg-neutral-700 transition-colors"
        >
          OK
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4 relative grid grid-cols-2 items-center">
      <button
        type="button"
        onClick={onCancel}
        disabled={isSubmitting}
        className="py-2 rounded-full text-[15px] font-medium text-neutral-100 hover:bg-white/5 active:bg-white/10 disabled:opacity-50 transition-colors"
      >
        Cancel
      </button>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-5 bg-neutral-600/80"
      />
      <button
        type="button"
        onClick={onSend}
        disabled={isSubmitting}
        className="py-2 rounded-full text-[15px] font-medium text-neutral-100 hover:bg-white/5 active:bg-white/10 disabled:opacity-50 transition-colors"
      >
        {isSubmitting ? 'Sending...' : 'Send'}
      </button>
    </div>
  );
}

