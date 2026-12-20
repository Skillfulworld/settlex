"use client";
import { useState } from 'react';
import { useRouter, notFound } from 'next/navigation';
import { useContacts } from '@/context/ContactContext';
import { Button, Input, SectionHeader } from '@/components/ui';
import { X, PencilLine, Trash2, Undo2 } from 'lucide-react';

export default function EditContactPage({ params }: { params: { id: string } }) {
  const { contacts, isLoaded } = useContacts();
  const contact = contacts.find((c: any) => c.id === params.id);

  // Contacts load a moment after the page opens: wait instead of showing a 404
  if (!contact) {
    if (!isLoaded) return <div className="min-h-screen bg-[var(--md-sys-color-background)]" />;
    notFound();
  }
  return <EditContactForm contact={contact} />;
}

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

interface WalletDraft { id: string; label: string; address: string; original: string; originalLabel: string; removed: boolean }

function EditContactForm({ contact }: { contact: any }) {
  const router = useRouter();
  const { updateContact, updateWallet, deleteWallet } = useContacts();
  const [name, setName] = useState(contact.name);
  const [notes, setNotes] = useState(contact.notes ?? '');
  const [wallets, setWallets] = useState<WalletDraft[]>(() =>
    (contact.wallets ?? []).map((w: any) => ({
      id: String(w.id),
      label: w.name || w.provider || '',
      address: w.address ?? '',
      original: w.address ?? '',
      originalLabel: w.name || w.provider || '',
      removed: false,
    })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patchWallet = (id: string, patch: Partial<WalletDraft>) => {
    setWallets((list) => list.map((w) => (w.id === id ? { ...w, ...patch } : w)));
    setErrors((e) => { const n = { ...e }; delete n[id]; return n; });
  };

  const kept = wallets.filter((w) => !w.removed);

  const handleSave = () => {
    // Every wallet that stays must have a real 0x address before anything is saved (removed ones are ignored)
    const next: Record<string, string> = {};
    for (const w of kept) {
      if (!ADDRESS_RE.test(w.address.trim())) next[w.id] = 'Enter a valid wallet address: 0x followed by 40 letters and numbers. Or remove this wallet.';
    }
    if (Object.keys(next).length > 0) { setErrors(next); return; }

    updateContact(contact.id, { name, notes });
    for (const w of kept) {
      const address = w.address.trim();
      const label = w.label.trim();
      if (address !== w.original || label !== w.originalLabel) {
        updateWallet(contact.id, w.id, { address, ...(label ? { name: label } : {}) });
      }
    }
    for (const w of wallets) if (w.removed) deleteWallet(contact.id, w.id);
    router.back();
  };

  return (
    <div className="min-h-screen bg-[var(--md-sys-color-background)] p-4 pb-28">
      <div className="flex items-center gap-4 py-6">
        <button onClick={() => router.back()} aria-label="Close" className="rounded-full border border-[#E7E5F6] bg-white p-2 text-[#1C1C1E] shadow-sm">
          <X className="h-6 w-6" />
        </button>
        <h1 className="text-2xl font-semibold text-[var(--md-sys-color-on-background)]">Edit contact</h1>
      </div>

      <div className="flex flex-col items-center py-4">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6] shadow-sm">
          <PencilLine className="h-10 w-10" />
        </div>
      </div>

      <div className="space-y-6 rounded-[32px] border border-[#E7E5F6] bg-white p-5 shadow-[0_8px_24px_rgba(79,70,229,0.06)]">
        <Input label="Full name" value={name} onChange={(e: any) => setName(e.target.value)} />
        <SectionHeader title="Contact Info" />
        <Input label="Notes" value={notes} onChange={(e: any) => setNotes(e.target.value)} />

        {wallets.length > 0 && (
          <>
            <SectionHeader title="Wallets" />
            <div className="space-y-5">
              {wallets.map((w, i) =>
                w.removed ? (
                  <div key={w.id} className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-[#E7E5F6] bg-[#F6F5FF] px-4 py-3">
                    <p className="min-w-0 truncate text-sm text-[#5A6178]">
                      Wallet {i + 1} <span className="font-medium text-[#111827]">{w.label || 'Wallet'}</span> will be removed when you save.
                    </p>
                    <button
                      type="button"
                      onClick={() => patchWallet(w.id, { removed: false })}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D6D3FF] bg-white px-3 py-1.5 text-sm font-semibold text-[#4F46E5] hover:bg-[#EEF0FF]"
                    >
                      <Undo2 className="h-4 w-4" aria-hidden /> Undo
                    </button>
                  </div>
                ) : (
                  <div key={w.id} className="space-y-3 rounded-2xl border border-[#E7E5F6] bg-[#F6F5FF] p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#5A6178]">Wallet {i + 1}</p>
                      {kept.length > 1 && (
                        <button
                          type="button"
                          onClick={() => patchWallet(w.id, { removed: true })}
                          aria-label={`Remove wallet ${i + 1}`}
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm font-semibold text-[#B42318] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden /> Remove
                        </button>
                      )}
                    </div>
                    <Input label="Wallet name" value={w.label} onChange={(e: any) => patchWallet(w.id, { label: e.target.value })} />
                    <Input
                      label="Wallet address"
                      value={w.address}
                      onChange={(e: any) => patchWallet(w.id, { address: e.target.value })}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      aria-invalid={errors[w.id] ? true : undefined}
                      placeholder="0x..."
                    />
                    {errors[w.id] && <p role="alert" className="ml-1 text-sm text-[#B42318]">{errors[w.id]}</p>}
                  </div>
                ),
              )}
            </div>
          </>
        )}

        <div className="pt-4">
          <Button className="w-full !text-base" onClick={handleSave}>
            Save Changes
          </Button>
        </div>
      </div>
    </div>
  );
}
