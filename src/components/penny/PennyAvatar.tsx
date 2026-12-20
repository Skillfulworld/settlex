/**
 * Penny's avatar: a friendly cartoon, drawn as inline SVG so it stays sharp at any size.
 * Shown inside a circle by the launcher (blue ring) and next to her chat bubbles.
 */
export function PennyAvatar({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Penny"
      className={className}
    >
      <defs>
        <clipPath id="penny-clip">
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath="url(#penny-clip)">
        {/* background */}
        <rect width="64" height="64" fill="#E8E5FF" />
        {/* shoulders (purple hoodie) */}
        <path d="M6 66c1-13 12-19 26-19s25 6 26 19z" fill="#6D5DF6" />
        <path d="M26 47c1.5 4 10.5 4 12 0" fill="none" stroke="#5546D6" strokeWidth="1.6" strokeLinecap="round" />
        {/* neck */}
        <rect x="27.5" y="40" width="9" height="9" rx="4" fill="#F4C3A0" />
        {/* hair behind the face */}
        <path d="M13 31c0-12 8-20 19-20s19 8 19 20c0 7-2 12-5 15l-4-6V28H22v12l-4 6c-3-3-5-8-5-15z" fill="#16334F" />
        {/* face */}
        <ellipse cx="32" cy="31" rx="14.5" ry="15.5" fill="#FFD9BD" />
        {/* fringe */}
        <path d="M16.5 27c1-9 8-14 16-14 8 0 14 4 15.5 14-4-4.5-9-6.5-15-6.5-6.5 0-12 2.2-16.5 6.5z" fill="#16334F" />
        {/* eyes */}
        <ellipse cx="26" cy="32" rx="2.3" ry="3" fill="#16334F" />
        <ellipse cx="38" cy="32" rx="2.3" ry="3" fill="#16334F" />
        <circle cx="26.8" cy="30.9" r="0.9" fill="#fff" />
        <circle cx="38.8" cy="30.9" r="0.9" fill="#fff" />
        {/* blush */}
        <ellipse cx="21.2" cy="37.3" rx="2.8" ry="1.8" fill="#FF9F9A" opacity="0.55" />
        <ellipse cx="42.8" cy="37.3" rx="2.8" ry="1.8" fill="#FF9F9A" opacity="0.55" />
        {/* smile */}
        <path d="M28 38.2c1.6 2.3 6.4 2.3 8 0" fill="none" stroke="#16334F" strokeWidth="1.7" strokeLinecap="round" />
        {/* coin hair clip */}
        <circle cx="47" cy="20" r="5" fill="#F7C948" stroke="#D99A12" strokeWidth="1.2" />
        <circle cx="47" cy="20" r="3" fill="none" stroke="#D99A12" strokeWidth="0.9" />
        <path d="M47 17.8v4.4M45.6 19.1c0-.8 2.8-.8 2.8 0 0 .9-2.8.5-2.8 1.4 0 .8 2.8.8 2.8 0" fill="none" stroke="#B87C0A" strokeWidth="0.8" strokeLinecap="round" />
      </g>
    </svg>
  );
}
