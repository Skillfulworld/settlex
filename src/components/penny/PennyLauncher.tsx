"use client";

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { PennyAvatar } from './PennyAvatar';
import { PennyPanel } from './PennyPanel';
import { usePenny, type PennyMode } from '@/hooks/usePenny';

/**
 * Where the button sits.
 * - Phones (under 900px): bottom-right, above the bottom bar.
 * - Tablet / desktop in the app: top-right beside the page content, not at the bottom of the screen.
 *   On the two-column desktop layout it moves to the decorative side (set by PageLayout) so it never covers the boxes.
 * - Landing page: bottom-right corner.
 */
const SIDE_SWITCH = 'lg:[html[data-penny-side=left]_&]:right-auto lg:[html[data-penny-side=left]_&]:left-6';
const PLACE = {
  app: `bottom-[92px] right-4 min-[900px]:bottom-auto min-[900px]:top-[132px] min-[900px]:right-6 ${SIDE_SWITCH}`,
  appAboveAdd: `bottom-[164px] right-4 min-[900px]:bottom-auto min-[900px]:top-[132px] min-[900px]:right-6 ${SIDE_SWITCH}`,
  visitor: 'bottom-5 right-4 lg:bottom-6 lg:right-6',
} as const;

/** Floating button (Penny's avatar in a blue ring) that opens the chat. */
export function PennyLauncher({ mode = 'app' }: { mode?: PennyMode }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const penny = usePenny(mode);
  const pathname = usePathname();
  // The Contacts list has its own floating "+" button in the same corner: sit just above it on phones
  // On phones, keep Penny clear of the "+" button (Contacts list) and of the floating Save button on contact forms.
  const aboveAddButton = mode === 'app' && (
    pathname === '/contacts' || pathname === '/contacts/add' || /^\/contacts\/[^/]+\/(edit|wallets\/add)$/.test(pathname ?? '')
  );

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
            className={`fixed ${PLACE[mode === 'visitor' ? 'visitor' : aboveAddButton ? 'appAboveAdd' : 'app']} z-50 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-[3px] border-[#3B82F6] bg-white shadow-[0_8px_24px_rgba(59,130,246,0.30)]`}
          >
            <PennyAvatar size={50} />
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>{open && <PennyPanel penny={penny} onClose={() => setOpen(false)} />}</AnimatePresence>
    </>
  );
}
