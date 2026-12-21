"use client";

import { useState } from 'react';
import { chainLogoFor } from '@/lib/chainLogos';

/**
 * A small round chain logo that sits next to text. Shows a neutral dot for chains without a logo
 * (and if a logo file ever fails to load), so the text never jumps around.
 */
export function ChainLogo({ chainId, size = 16, className = '' }: { chainId: string | number | null | undefined; size?: number; className?: string }) {
  const src = chainLogoFor(chainId);
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size } as const;
  if (!src || failed) return <span aria-hidden className={`inline-block shrink-0 rounded-full bg-current opacity-30 ${className}`} style={box} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" aria-hidden width={size} height={size} onError={() => setFailed(true)} className={`shrink-0 rounded-full bg-[#EDEBFF] object-cover ${className}`} style={box} />;
}
