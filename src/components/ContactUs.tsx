"use client";
import { useEffect } from 'react';
import { MessageCircle, Mail, ExternalLink } from 'lucide-react';

export const SUPPORT_X_URL = 'https://x.com/Settle_xchange';
export const SUPPORT_X_HANDLE = '@Settle_xchange';
// Public support address, set in the environment so it is never hard-coded.
const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? '').trim();
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(SUPPORT_EMAIL);

/** Modal with the ways to reach Settle Exchange support. */
export function ContactUsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/35 px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Contact us"
    >
      <div
        className="w-full max-w-sm rounded-[28px] border border-[#E7E5F6] bg-white p-5 shadow-[0_20px_50px_rgba(79,70,229,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 text-lg font-semibold text-[#1C1C1E]">Contact us</div>
        <p className="mb-4 text-sm text-[#5A6178]">Questions, bugs or feedback? Reach the Settle Exchange team here.</p>

        <div className="space-y-2">
          <a
            href={SUPPORT_X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-2xl border border-[#E7E5F6] bg-white p-3.5 transition-colors hover:bg-[#F9FAFB]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
              <MessageCircle className="h-5 w-5" />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-semibold text-[#1C1C1E]">Message us on X</span>
              <span className="block text-xs text-[#5A6178]">{SUPPORT_X_HANDLE}</span>
            </span>
            <ExternalLink className="h-4 w-4 text-[#8A90A8]" />
          </a>

          {EMAIL_OK && (
            <a
              href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Settle Exchange support')}`}
              className="flex items-center gap-3 rounded-2xl border border-[#E7E5F6] bg-white p-3.5 transition-colors hover:bg-[#F9FAFB]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
                <Mail className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[#1C1C1E]">Email us</span>
                <span className="block truncate text-xs text-[#5A6178]">{SUPPORT_EMAIL}</span>
              </span>
              <ExternalLink className="h-4 w-4 text-[#8A90A8]" />
            </a>
          )}
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full rounded-2xl bg-[#F2F3F5] px-4 py-2.5 text-sm font-semibold text-[#1C1C1E] transition-colors hover:bg-[#E8E9EC]"
        >
          Close
        </button>
      </div>
    </div>
  );
}
