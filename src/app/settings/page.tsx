"use client";
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { Card, SectionHeader, Avatar } from '@/components/ui';
import PageLayout from '@/components/PageLayout';
import {
  Moon,
  Bell,
  Languages,
  Info,
  ShieldCheck,
  HelpCircle,
  ChevronRight,
  Sparkles,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactContext';
import { ContactUsDialog } from '@/components/ContactUs';

type DialogState = {
  title: string;
  message: string;
} | null;

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function SettingsPage() {
  const { walletAddress, connectWallet } = useWallet();
  const { signIn } = useAuth();
  const { syncNow, syncStatus, syncMessage, lastSyncedAt, canSync } = useContacts();
  const [contactOpen, setContactOpen] = useState(false);
  const [notifications, setNotifications] = useState(true);

  const handleUpdateContacts = async () => {
    if (!walletAddress) { await connectWallet(); return; }
    if (!canSync) { await signIn(); return; } // the automatic sync runs right after sign-in
    await syncNow({ manual: true });
  };

  const contactsStatusText = !walletAddress
    ? 'Connect your wallet to sync your contacts and profile'
    : !canSync
      ? 'Sign in with your wallet to sync your contacts and profile'
      : syncStatus === 'syncing'
        ? 'Updating…'
        : syncStatus === 'error'
          ? (syncMessage ?? 'Could not update. Tap to retry')
          : lastSyncedAt
            ? `Contacts and profile · updated ${timeAgo(lastSyncedAt)}`
            : 'Sync your contacts and profile across your devices';
  const [dialog, setDialog] = useState<DialogState>(null);
  
  const [profile, setProfile] = useState({ name: 'My Profile', username: '@username', avatar: null as string | null });

  useEffect(() => {
    if (!walletAddress) return;
    const load = () => {
      try {
        const raw = localStorage.getItem(`settlex_profile_${walletAddress.toLowerCase()}`);
        if (raw) {
          const p = JSON.parse(raw);
          setProfile({
            name: p.username || 'My Profile',
            username: p.username ? `@${p.username.replace(/^@/, '')}` : '@username',
            avatar: p.avatar || null,
          });
        }
      } catch { /* ignore */ }
    };
    load();
    // A newer profile arrived from another device
    window.addEventListener('settlex:profile-updated', load);
    return () => window.removeEventListener('settlex:profile-updated', load);
  }, [walletAddress]);

  return (
    <PageLayout brandSide="left">
    <div className="bg-[var(--md-sys-color-background)] p-4 pb-28">
      <div className="py-6">
        <h1 className="text-3xl font-semibold text-[var(--md-sys-color-on-background)]">Settings</h1>
      </div>

      <Link href="/settings/profile" className="mb-8 block">
        <Card className="flex items-center gap-4 border-none bg-[#EDEBFF]">
          {profile.avatar ? (
            <img src={profile.avatar} alt="Avatar" className="w-12 h-12 rounded-full object-cover" />
          ) : (
            <Avatar initials={profile.name.substring(0,2).toUpperCase()} color="#6D5DF6" size="lg" />
          )}
          <div>
            <div className="font-semibold text-[#2F2A6B]">{profile.name}</div>
            <div className="text-sm text-[#5A6178]">{profile.username}</div>
          </div>
          <ChevronRight className="ml-auto h-5 w-5 text-[#6D5DF6]" />
        </Card>
      </Link>

      <div className="space-y-4">
        <SectionHeader title="Preferences" />
        <SettingItem title="Dark Mode" description="Coming soon" />
        <SettingToggle title="Notifications" checked={notifications} onChange={() => setNotifications(!notifications)} />
        <SettingItem title="Language" description="English (US)" onClick={() => setDialog({ title: 'Language', message: 'Multi-language support coming soon.' })} />

        <SectionHeader title="Account" />
        <button
          type="button"
          onClick={handleUpdateContacts}
          disabled={syncStatus === 'syncing'}
          className="flex w-full items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4 text-left transition-colors hover:bg-[#F9FAFB] disabled:opacity-70"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
            <RefreshCw className={`h-5 w-5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
          </div>
          <div className="flex-1">
            <div className="font-medium text-[#1C1C1E]">Update user info</div>
            <div className="text-sm text-[#5A6178]">{contactsStatusText}</div>
          </div>
          <ChevronRight className="h-5 w-5 text-[#5A6178]" />
        </button>

        <SectionHeader title="About" />
        <SettingItem title="Version" description="1.0.0-alpha" onClick={() => setDialog({ title: 'Version', message: 'Settle Exchange\nVersion 1.0.0-alpha\nBuilt on Arc Mainnet' })} />
        <SettingItem title="Privacy Policy" onClick={() => setDialog({ title: 'Privacy Policy', message: 'Privacy Policy coming soon.' })} />
        <Link
          href="/stats"
          className="flex w-full items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4 text-left transition-colors hover:bg-[#F9FAFB]"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-medium text-[#1C1C1E]">SettleX stats</p>
            <p className="text-[13px] text-[#5A6178]">Verified activity on Arc, with proof you can check</p>
          </div>
          <ChevronRight className="h-5 w-5 text-[#5A6178]" />
        </Link>

        <SectionHeader title="Help" />
        <button
          type="button"
          onClick={() => setContactOpen(true)}
          className="flex w-full items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4 text-left transition-colors hover:bg-[#F9FAFB]"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <div className="font-medium text-[#1C1C1E]">Contact us</div>
            <div className="text-sm text-[#5A6178]">Reach us on X or by email</div>
          </div>
          <ChevronRight className="h-5 w-5 text-[#5A6178]" />
        </button>
      </div>

      <ContactUsDialog open={contactOpen} onClose={() => setContactOpen(false)} />

      {dialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 px-4">
          <div className="w-full max-w-sm rounded-[28px] border border-[#E7E5F6] bg-white p-5 shadow-[0_20px_50px_rgba(79,70,229,0.18)]">
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#5A6178]">{dialog.title}</div>
            <div className="whitespace-pre-line text-sm leading-6 text-[#1C1C1E]">{dialog.message}</div>
            <button onClick={() => setDialog(null)} className="mt-5 rounded-2xl bg-[#6D5DF6] px-4 py-2.5 text-sm font-semibold text-white">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
    </PageLayout>
  );
}

function SettingItem({ title, description, onClick }: { title: string; description?: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4 text-left transition-colors hover:bg-[#F9FAFB]">
      <div className="flex-1">
        <div className="font-medium text-[#1C1C1E]">{title}</div>
        {description && <div className="text-sm text-[#5A6178]">{description}</div>}
      </div>
      <ChevronRight className="h-5 w-5 text-[#5A6178]" />
    </button>
  );
}

function SettingToggle({ title, checked, onChange }: { title: string; checked: boolean; onChange: () => void }) {
  return (
    <div className="flex items-center gap-4 rounded-[24px] border border-[#E7E5F6] bg-white p-4">
      <div className="flex-1 font-medium text-[#1C1C1E]">{title}</div>
      <button onClick={onChange} className={`relative h-7 w-12 rounded-full transition-colors ${checked ? 'bg-[#6D5DF6]' : 'bg-[#E7E5F6]'}`}>
        <div className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform ${checked ? 'left-6' : 'left-1'}`} />
      </button>
    </div>
  );
}
