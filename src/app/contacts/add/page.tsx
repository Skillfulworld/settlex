"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useContacts } from '@/context/ContactContext';
import { useWallet } from '@/context/WalletContext';
import { markContactSaved, CONTACT_SAVED_EVENT } from '@/lib/taskProgress';
import { Button, Input, SectionHeader } from '@/components/ui';
import { X, UserPlus } from 'lucide-react';

export default function AddContactPage() {
  const router = useRouter();
  const { addContact, addWallet } = useContacts();
  const { walletAddress: myWallet } = useWallet();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [walletAddress, setWalletAddress] = useState('');
  const [walletError, setWalletError] = useState('');

  const handleSave = () => {
    if (!name.trim()) return;
    setWalletError('');
    if (walletAddress && !/^0x[0-9a-fA-F]{40}$/.test(walletAddress.trim())) {
      setWalletError('Invalid Ethereum address (must be 0x followed by 40 hex characters)');
      return;
    }
    const id = addContact({ name, notes });
    if (walletAddress.trim()) {
      addWallet(id, {
        address: walletAddress.trim().toLowerCase(),
        provider: 'Other',
        name: 'Main',
        isDefault: true,
      });
      // A first new contact with a wallet address today completes the daily task by itself
      if (myWallet && markContactSaved(myWallet)) window.dispatchEvent(new CustomEvent(CONTACT_SAVED_EVENT));
    }
    router.push('/contacts');
  };

  return (
    <div className="min-h-screen bg-[var(--md-sys-color-background)] p-4 pb-28 min-[900px]:pb-8">
      <div className="flex items-center gap-4 py-3">
        <button onClick={() => router.back()} className="rounded-full border border-[#E7E5F6] bg-white p-2 text-[#1C1C1E] shadow-sm">
          <X className="h-6 w-6" />
        </button>
        <h1 className="text-2xl font-semibold text-[var(--md-sys-color-on-background)]">Create contact</h1>
      </div>

      <div className="flex flex-col items-center py-3">
        <div className="mb-1 flex h-16 w-16 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6] shadow-sm">
          <UserPlus className="h-8 w-8" />
        </div>
      </div>

      <div className="space-y-4 rounded-[32px] border border-[#E7E5F6] bg-white p-5 shadow-[0_8px_24px_rgba(79,70,229,0.06)]">
        <Input label="Full name" placeholder="e.g. Alice Johnson" value={name} onChange={(e: any) => setName(e.target.value)} />

        <SectionHeader title="Contact Info" />
        <div>
          <Input
            label="Wallet Address"
            placeholder="0x..."
            value={walletAddress}
            onChange={(e: any) => { setWalletAddress(e.target.value); setWalletError(''); }}
          />
          {walletError && <p className="mt-1 text-xs text-red-500">{walletError}</p>}
        </div>
        <Input label="Notes" placeholder="Additional details..." value={notes} onChange={(e: any) => setNotes(e.target.value)} />

      </div>

      <div className="sticky bottom-[84px] z-30 mt-4 min-[900px]:bottom-4">
        <Button className="w-full !text-base shadow-[0_10px_24px_rgba(79,70,229,0.28)]" onClick={handleSave}>
          Save Contact
        </Button>
      </div>
    </div>
  );
}
