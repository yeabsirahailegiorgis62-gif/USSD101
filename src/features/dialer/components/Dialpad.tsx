interface KeypadKey {
  digit: string;
  letters?: string;
  ariaLabel: string;
}

const KEYPAD_KEYS: readonly KeypadKey[] = [
  { digit: '1', letters: '', ariaLabel: '1' },
  { digit: '2', letters: 'ABC', ariaLabel: '2 A B C' },
  { digit: '3', letters: 'DEF', ariaLabel: '3 D E F' },
  { digit: '4', letters: 'GHI', ariaLabel: '4 G H I' },
  { digit: '5', letters: 'JKL', ariaLabel: '5 J K L' },
  { digit: '6', letters: 'MNO', ariaLabel: '6 M N O' },
  { digit: '7', letters: 'PQRS', ariaLabel: '7 P Q R S' },
  { digit: '8', letters: 'TUV', ariaLabel: '8 T U V' },
  { digit: '9', letters: 'WXYZ', ariaLabel: '9 W X Y Z' },
  { digit: '*', ariaLabel: 'Star' },
  { digit: '0', letters: '+', ariaLabel: '0 Plus' },
  { digit: '#', ariaLabel: 'Hash' },
];

interface DialpadProps {
  onKeyPress: (digit: string) => void;
  disabled?: boolean;
}

export function Dialpad({ onKeyPress, disabled = false }: DialpadProps) {
  return (
    <div
      role="group"
      aria-label="Phone keypad"
      className="w-full max-w-[260px] min-[360px]:max-w-[288px] mx-auto grid grid-cols-3 gap-x-3 min-[360px]:gap-x-5 gap-y-1.5 min-[360px]:gap-y-2.5 place-items-center"
    >
      {KEYPAD_KEYS.map((item) => (
        <button
          key={item.digit}
          type="button"
          disabled={disabled}
          aria-label={item.ariaLabel}
          onClick={() => onKeyPress(item.digit)}
          className="w-[58px] h-[52px] min-[360px]:w-[68px] min-[360px]:h-[64px] sm:w-[74px] sm:h-[74px] [@media(max-height:620px)]:w-[56px] [@media(max-height:620px)]:h-[48px] rounded-full flex flex-col items-center justify-center text-white hover:bg-neutral-900/90 active:bg-neutral-800 active:scale-95 disabled:opacity-50 transition duration-100 select-none"
        >
          <span
            className={`font-normal leading-none ${
              item.digit === '*' || item.digit === '#'
                ? 'text-[26px] min-[360px]:text-[30px]'
                : 'text-[28px] min-[360px]:text-[32px]'
            }`}
          >
            {item.digit}
          </span>
          {item.digit === '1' ? (
            <span
              aria-hidden="true"
              className="mt-1 flex items-center justify-center min-h-[12px] text-neutral-400"
            >
              <svg
                className="w-3.5 h-2.5"
                viewBox="0 0 20 10"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="5" cy="5" r="3" />
                <circle cx="15" cy="5" r="3" />
                <line x1="5" y1="8" x2="15" y2="8" />
              </svg>
            </span>
          ) : (
            item.letters !== undefined && (
              <span className="mt-0.5 min-[360px]:mt-1 text-[9px] min-[360px]:text-[10px] font-medium tracking-[0.18em] text-neutral-400 min-h-[11px] min-[360px]:min-h-[12px]">
                {item.letters}
              </span>
            )
          )}
        </button>
      ))}
    </div>
  );
}
