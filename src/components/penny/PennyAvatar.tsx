"use client";

import { useState } from 'react';

/**
 * Penny's avatar.
 *
 * If the portrait file `public/branding/penny-avatar.png` exists, it is used as is. Until then (or if
 * it ever fails to load) a drawn version of the same look is shown, so the avatar is never blank.
 * It is shown inside a circle by the launcher (blue ring) and next to her chat bubbles.
 */
const PHOTO = '/branding/penny-avatar.png';
let photoMissing = false;   // remembered for this page load so a missing file is only requested once

export function PennyAvatar({ size = 40, className = '' }: { size?: number; className?: string }) {
  const [useDrawing, setUseDrawing] = useState(photoMissing);

  if (!useDrawing) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={PHOTO}
        width={size}
        height={size}
        alt="Penny"
        draggable={false}
        onError={() => { photoMissing = true; setUseDrawing(true); }}
        className={className}
        style={{ width: size, height: size, objectFit: 'cover', borderRadius: '9999px' }}
      />
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Penny" className={className}>
      <defs>
        <clipPath id="penny-clip">
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath="url(#penny-clip)">
        {/* background */}
        <rect width="64" height="64" fill="#CFF4FF" />
        {/* long dark hair behind everything */}
        <path d="M32 3C16 3 8 14 8 28c0 10-3 18-5 28v8h58v-8c-2-10-5-18-5-28C56 14 48 3 32 3z" fill="#3B1F1F" />
        {/* red streaks in the back hair */}
        <path d="M9 40c-2 8-1 16-4 24h11c-2-9-1-17-3-24z" fill="#E3192B" />
        <path d="M55 40c2 8 1 16 4 24H48c2-9 1-17 3-24z" fill="#E3192B" />
        {/* light-blue tee */}
        <path d="M2 64c2-12 12-16 22-17h16c10 1 20 5 22 17z" fill="#A9ECF7" />
        <path d="M25 47c1 4.5 13 4.5 14 0" fill="none" stroke="#6FC6D6" strokeWidth="1.3" strokeLinecap="round" />
        {/* neck */}
        <rect x="27.5" y="40" width="9" height="9" rx="3.5" fill="#FAD9C7" />
        {/* face */}
        <path d="M17.500 27C17.500 16.500 23.500 13 32 13s14.500 3.500 14.500 14c0 9.500-5.500 17-14.500 17S17.500 36.500 17.500 27z" fill="#FFE9DD" />
        {/* dark curtains of hair, centre part */}
        <path d="M32 8.500C20 8.500 13 18 13 30c0 7-1.500 13-4.500 19 5.500-1.500 9-7 10-14.500.5-6.500 2.500-14 6.500-18.500 2.800-3 5.500-4.500 6.500-4.800z" fill="#3B1F1F" />
        <path d="M32 8.500C44 8.500 51 18 51 30c0 7 1.500 13 4.500 19-5.500-1.500-9-7-10-14.500-.5-6.500-2.500-14-6.500-18.500-2.800-3-5.500-4.500-6.500-4.800z" fill="#3B1F1F" />
        {/* red streaks framing the face, starting at the part */}
        <path d="M28 12.800c-3.200 1.500-5.200 4.200-6 8-.8 3.800-.8 7.500-1.700 11.500-.5 2.600-1.300 5-2.600 7.200 2.800-1.600 4.300-4.300 5-7.800.8-4.200.7-8.400 2.300-12 .7-1.500 1.700-3.800 3-6.900z" fill="#E3192B" />
        <path d="M36 12.800c3.200 1.500 5.200 4.200 6 8 .8 3.800.8 7.500 1.700 11.500.5 2.600 1.300 5 2.600 7.200-2.800-1.600-4.300-4.300-5-7.800-.8-4.200-.7-8.400-2.300-12-.7-1.500-1.700-3.800-3-6.900z" fill="#E3192B" />
        {/* pearl earrings */}
        <circle cx="18.800" cy="38.300" r="1.150" fill="#FFFFFF" stroke="#E3DCDC" strokeWidth="0.4" />
        <circle cx="45.200" cy="38.300" r="1.150" fill="#FFFFFF" stroke="#E3DCDC" strokeWidth="0.4" />
        {/* eyebrows */}
        <path d="M22.500 24.800c1.900-1.300 5-1.400 7-.4" fill="none" stroke="#2D1818" strokeWidth="1.050" strokeLinecap="round" />
        <path d="M41.500 24.800c-1.900-1.300-5-1.400-7-.4" fill="none" stroke="#2D1818" strokeWidth="1.050" strokeLinecap="round" />
        {/* eyes */}
        <ellipse cx="26" cy="30.500" rx="2" ry="2.350" fill="#3A2323" />
        <ellipse cx="38" cy="30.500" rx="2" ry="2.350" fill="#3A2323" />
        <circle cx="26.650" cy="29.700" r="0.750" fill="#FFFFFF" />
        <circle cx="38.650" cy="29.700" r="0.750" fill="#FFFFFF" />
        <path d="M23.300 29.300c1.200-1.400 4.200-1.400 5.400 0" fill="none" stroke="#1A1010" strokeWidth="0.950" strokeLinecap="round" />
        <path d="M35.300 29.300c1.200-1.400 4.200-1.400 5.400 0" fill="none" stroke="#1A1010" strokeWidth="0.950" strokeLinecap="round" />
        {/* black rectangular glasses */}
        <rect x="21.600" y="27" width="9.200" height="6.800" rx="1.700" fill="#FFFFFF" fillOpacity="0.10" stroke="#111111" strokeWidth="1.150" />
        <rect x="33.200" y="27" width="9.200" height="6.800" rx="1.700" fill="#FFFFFF" fillOpacity="0.10" stroke="#111111" strokeWidth="1.150" />
        <path d="M30.800 28.800h2.400M21.600 28.200l-2.300-.5M42.400 28.200l2.300-.5" fill="none" stroke="#111111" strokeWidth="1.050" strokeLinecap="round" />
        {/* nose */}
        <path d="M32 33.800c-.6 1.400-.8 2.500 0 2.900.6-.2.9-.6.6-1.100" fill="none" stroke="#E8B6A2" strokeWidth="0.700" strokeLinecap="round" />
        {/* blush */}
        <ellipse cx="22.200" cy="37.500" rx="2.800" ry="1.700" fill="#FF9F9A" opacity="0.28" />
        <ellipse cx="41.800" cy="37.500" rx="2.800" ry="1.700" fill="#FF9F9A" opacity="0.28" />
        {/* soft smile */}
        <path d="M28.500 39.700c1.600-.5 2.800 0 3.500.3.700-.3 1.900-.8 3.500-.3-1 2-6 2-7 0z" fill="#F1948A" />
      </g>
    </svg>
  );
}
