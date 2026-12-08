// Sirri's mark: a solid circle (the club) with a keyhole cut through it (only members get in).
// One path, even-odd fill, currentColor, so it takes the colour of the text around it.
export const LOGO_PATH =
  "M 128 0 A 128 128 0 1 1 127.99 0 Z M 113 136.7 L 104 196 L 152 196 L 143 136.7 A 36 36 0 1 0 113 136.7 Z";

export function LogoIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 256 256" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
      <path d={LOGO_PATH} />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <LogoIcon className="wordmark-icon" />
      <span>Sirri</span>
    </span>
  );
}
