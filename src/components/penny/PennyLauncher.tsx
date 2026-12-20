"use client";

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { PennyAvatar } from './PennyAvatar';
import { PennyPanel } from './PennyPanel';
import { usePenny, type PennyMode } from '@/hooks/usePenny';

/** Floating button (Penny's avatar in a blue ring) that opens the chat. */
export function PennyLauncher({ mode = 'app' }: { mode?: PennyMode }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const penny = usePenny(mode);
  const pathname = usePathname();
  // The Contacts list has its own floating "+" button in the same corner: sit just above it on phones
  const aboveAddButton = mode === 'app' && pathname === '/contacts';

  return (
    <>
      <AnimatePresence>
        {!open && (
          <motion.button
            type="button"
            aria-label="Chat with Penny"
            onClick={() => setOpen(true)}
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
            whileHover={reduce ? undefined : { scale: 1.06 }}
            whileTap={reduce ? undefined : { scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            className={`fixed ${mode === 'visitor' ? 'bottom-5' : aboveAddButton ? 'bottom-[164px]' : 'bottom-[92px]'} right-4 z-50 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-[3px] border-[#3B82F6] bg-white shadow-[0_8px_24px_rgba(59,130,246,0.30)] lg:bottom-6 lg:right-6`}
          >
            <PennyAvatar size={50} />
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>{open && <PennyPanel penny={penny} onClose={() => setOpen(false)} />}</AnimatePresence>
    </>
  );
}
