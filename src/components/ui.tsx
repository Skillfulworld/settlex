"use client";

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { ReactNode, useEffect, useRef, useState, lazy, Suspense } from 'react';

import {
  Search,
  User,
  Plus,
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  Settings,
  Copy,
  ReceiptText,
  ArrowLeftRight,
  Star,
  Flame,
} from 'lucide-react';
import { usePoints } from '@/hooks/usePoints';
import { getChainDisplayName, isArcMainnetChainId, useWallet } from '@/context/WalletContext';
import { ChainLogo } from '@/components/ChainLogo';

const CheckInPanel = lazy(() => import('@/components/CheckInPanel'));

// ─── Page brand copy per route ─────────────────────────────────────────────────
const PAGE_COPY: Record<string, { eyebrow: string; heading: string; tagline: string; side: 'left' | 'right' }> = {
  '/contacts':    { eyebrow: 'Contacts',        heading: 'Money, connected.',          tagline: 'Keep the people and wallets you pay most, all in one place.',                   side: 'left'  },
  '/send':        { eyebrow: 'SEND USDC',     heading: 'Send it simply.',             tagline: 'Choose a contact, choose a wallet, and send USDC directly.',                   side: 'right' },
  '/swap':        { eyebrow: 'SWAP ASSETS',        heading: 'Change what you hold.',       tagline: 'Swap supported assets without leaving Settle Exchange.',                        side: 'left'  },
  '/swap/bridge': { eyebrow: 'Bridge',             heading: 'Move money further.',          tagline: 'Send to any chain in seconds with CCTP fast transfer.',                          side: 'left'  },
  '/transactions':{ eyebrow: 'YOUR ACTIVITY',     heading: 'Every move, accounted for.', tagline: 'See your payments, swaps and transfers in one clear history.',                  side: 'right' },
  '/points':      { eyebrow: 'YOUR POINTS',      heading: 'Earn as you go.',            tagline: 'Check in daily, complete tasks, and build your streak on Settle Exchange.',   side: 'left'  },
  '/settings':    { eyebrow: 'YOUR SETTLE EXCHANGE', heading: 'Everything, your way.',   tagline: 'Manage your profile, preferences and Settle Exchange experience.',              side: 'left'  },
};

// --- Avatar ---
export const Avatar = ({ initials, color, size = 'md' }: { initials: string; color?: string; size?: 'sm' | 'md' | 'lg' | 'xl' }) => {
  const sizeMap = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-12 h-12 text-base',
    lg: 'w-16 h-16 text-xl',
    xl: 'w-24 h-24 text-3xl',
  };

  const palette = ['#6D5DF6', '#4DA3FF', '#FF7A59', '#22C55E'];
  const fallbackColor = palette[initials.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % palette.length];
  const resolvedColor = color && color.startsWith('#') ? color : (color && color.startsWith('bg-') ? undefined : color) || fallbackColor;

  return (
    <div
      className={`${sizeMap[size]} rounded-full flex items-center justify-center text-white font-semibold shrink-0 shadow-sm`}
      style={{ backgroundColor: typeof resolvedColor === 'string' && resolvedColor.startsWith('#') ? resolvedColor : fallbackColor }}
    >
      {initials}
    </div>
  );
};

// --- BrandLogo ---
export const BrandLogo = ({ dark = false }: { dark?: boolean }) => (
  <Link href="/" className="flex items-center font-semibold transition-colors">
    <Image
      src="/branding/settlex-website-header-black.png"
      alt="Settle Exchange"
      width={140}
      height={32}
      className={`h-7 w-auto object-contain ${dark ? 'brightness-0 invert' : ''}`}
      priority
    />
  </Link>
);

// --- PageBrandPanel ---
// Per-page orb color configs — matches the reference image palette (soft blue, coral/pink, lavender, teal)
const PANEL_ORBS: Record<string, { a: string; b: string; c: string; accent: string }> = {
  '/contacts':     { a: 'bg-[#7B6EF6]',   b: 'bg-[#60B8FF]',   c: 'bg-[#A78BFA]',   accent: '#7B6EF6' },
  '/send':         { a: 'bg-[#FF8FA3]',   b: 'bg-[#FFB347]',   c: 'bg-[#FF6B9D]',   accent: '#FF6B9D' },
  '/swap':         { a: 'bg-[#60B8FF]',   b: 'bg-[#7B6EF6]',   c: 'bg-[#38BDF8]',   accent: '#60B8FF' },
  '/swap/bridge':  { a: 'bg-[#34D399]',   b: 'bg-[#60B8FF]',   c: 'bg-[#6EE7B7]',   accent: '#34D399' },
  '/transactions': { a: 'bg-[#A78BFA]',   b: 'bg-[#60B8FF]',   c: 'bg-[#7B6EF6]',   accent: '#A78BFA' },
  '/points':       { a: 'bg-[#FFB347]',   b: 'bg-[#FF7A59]',   c: 'bg-[#A78BFA]',   accent: '#FFB347' },
  '/settings':     { a: 'bg-[#FF8FA3]',   b: 'bg-[#A78BFA]',   c: 'bg-[#7B6EF6]',   accent: '#A78BFA' },
};

export const PageBrandPanel = ({ swapMode }: { swapMode?: 'swap' | 'bridge' }) => {
  const pathname = usePathname();
  const key = swapMode === 'bridge' ? '/swap/bridge' : pathname;
  const copy = PAGE_COPY[key] ?? PAGE_COPY['/contacts'];
  const orbs = PANEL_ORBS[key] ?? PANEL_ORBS['/contacts'];

  return (
    <div className="relative flex h-full w-full flex-col justify-center overflow-hidden bg-[#F6F5FF] px-12">

      {/* Gradient orbs — full-bleed from bottom-left, fade toward the app edge */}
      <div className={`pointer-events-none absolute -bottom-32 -left-32 h-[520px] w-[520px] rounded-full ${orbs.a} opacity-30 blur-[110px]`} />
      <div className={`pointer-events-none absolute bottom-1/4 -left-20 h-[360px] w-[360px] rounded-full ${orbs.b} opacity-20 blur-[90px]`} />
      <div className={`pointer-events-none absolute -top-16 left-1/4 h-[280px] w-[280px] rounded-full ${orbs.c} opacity-15 blur-[80px]`} />
      {/* Fade-to-page-color overlay — wipes color out toward the app/right edge */}
      <div className="pointer-events-none absolute inset-y-0 right-0 w-2/3 bg-gradient-to-l from-[#F6F5FF] via-[#F6F5FF]/70 to-transparent" />

      {/* Text — free, not in a card, vertically centered, generous size */}
      <div className="relative z-10 max-w-sm">
        <p className="mb-5 text-[11px] font-bold tracking-[0.22em] uppercase" style={{ color: orbs.accent }}>{copy.eyebrow}</p>
        <h2 className="mb-5 text-5xl font-bold leading-[1.05] tracking-[-0.03em] text-[#1C1C1E] text-balance" style={{ fontFamily: 'var(--font-display, Space Grotesk, sans-serif)' }}>{copy.heading}</h2>
        <p className="text-lg leading-relaxed text-[#5A6178] text-pretty">{copy.tagline}</p>
      </div>
    </div>
  );
};

// --- WalletHeader ---
export const WalletHeader = () => {
  const { isConnected, isConnecting, walletAddress, walletName, chainId, connectWallet, disconnectWallet, switchToArcMainnet } = useWallet();
  const { isCheckInAvailable } = usePoints();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLDivElement | null>(null);
  // On the swap page, the user may intentionally be on another chain for bridge — don't nag them
  const suppressWrongNetwork = pathname.startsWith('/swap');

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (buttonRef.current && !buttonRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleCopy = async () => {
    if (!walletAddress) return;
    try {
      await navigator.clipboard.writeText(walletAddress);
      setMenuOpen(false);
    } catch (error) {
      console.error('Failed to copy address', error);
    }
  };

  const handleSwitchNetwork = async () => {
    setSwitchError(null);
    const result = await switchToArcMainnet();
    if (!result.ok) {
      setSwitchError(result.error || 'Unable to switch network.');
    } else {
      setMenuOpen(false);
    }
  };

  const isArcMainnet = isArcMainnetChainId(chainId);

  if (isConnected) {
    return (
      <div ref={buttonRef} className="relative z-50 flex items-center gap-2">
        {/* Check-in notification button — always visible when available */}
        <button
          onClick={() => setCheckInOpen(prev => !prev)}
          className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
          title="Daily check-in"
        >
          <Flame className="h-4 w-4" />
          {isCheckInAvailable && (
            <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#D64545] shadow-sm" />
          )}
        </button>
        {checkInOpen && (
          <Suspense fallback={null}>
            <CheckInPanel onClose={() => setCheckInOpen(false)} />
          </Suspense>
        )}
        <button
          onClick={() => setMenuOpen((prev) => !prev)}
          className="flex items-center gap-2 rounded-full border border-[#E7E5F6] bg-[#F3F2FF] px-3 py-2 shadow-[0_8px_24px_rgba(79,70,229,0.06)]"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
            <Wallet className="h-4 w-4" />
          </div>
          <div className="text-left">
            <div className="text-sm font-semibold text-[#1C1C1E]">{walletName || 'Connected Wallet'}</div>
            <div className="text-xs text-[#5A6178]">{walletAddress ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}` : 'Connected'}</div>
          </div>
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-14 z-50 w-56 rounded-2xl border border-[#E7E5F6] bg-[#F6F5FF] p-2 shadow-[0_14px_36px_rgba(79,70,229,0.12)]">
            {/* Network badge — suppress wrong-network warning on swap/bridge page */}
            {isArcMainnet || suppressWrongNetwork ? (
              <div className="mb-2 flex items-center gap-2 px-2 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-[#5A6178]">
                <ChainLogo chainId={isArcMainnet ? 5042 : chainId} size={16} />
                <span>{isArcMainnet ? 'Arc Mainnet' : getChainDisplayName(chainId)}</span>
              </div>
            ) : (
              <button
                onClick={handleSwitchNetwork}
                className="mb-2 flex w-full items-center gap-1.5 rounded-xl bg-[#FDECEC] px-2 py-1.5 text-xs font-semibold text-[#D64545] hover:bg-[#F9D7D7] transition-colors"
              >
                <ChainLogo chainId={chainId} size={16} />
                <span className="min-w-0">Wrong Network: {getChainDisplayName(chainId)} · Tap to switch</span>
              </button>
            )}
            <div className="mb-2 break-all px-2 text-xs text-[#5A6178]">
              {walletAddress ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}` : 'Connected'}
            </div>
            <button onClick={handleCopy} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-[#1C1C1E] hover:bg-[#F3F2FF]">
              <Copy className="h-4 w-4" />
              Copy Address
            </button>
            {!isArcMainnet && !suppressWrongNetwork && (
              <button onClick={handleSwitchNetwork} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-[#6D5DF6] hover:bg-[#EDEBFF]">
                <Wallet className="h-4 w-4" />
                Switch to Arc Mainnet
              </button>
            )}
            <button onClick={() => { disconnectWallet(); setMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-[#D64545] hover:bg-[#FDECEC]">
              <Wallet className="h-4 w-4" />
              Disconnect
            </button>
            {switchError && (
              <div className="mt-2 rounded-xl border border-[#F9D7D7] bg-[#FDECEC] px-3 py-2 text-xs text-[#6B1F1F]">
                {switchError}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative z-50 flex items-center gap-2">
      {/* Check-in flame button — always shown regardless of wallet connection */}
      <button
        onClick={() => setCheckInOpen(prev => !prev)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
        title="Daily check-in"
      >
        <Flame className="h-4 w-4" />
        {isCheckInAvailable && (
          <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#D64545] shadow-sm" />
        )}
      </button>
      {checkInOpen && (
        <Suspense fallback={null}>
          <CheckInPanel onClose={() => setCheckInOpen(false)} />
        </Suspense>
      )}
      <button
        onClick={() => connectWallet()}
        className="whitespace-nowrap rounded-full bg-[#6D5DF6] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_8px_20px_rgba(109,93,246,0.18)] transition-all duration-200 active:scale-[0.98] lg:px-5 lg:py-3 lg:text-base lg:shadow-[0_10px_24px_rgba(109,93,246,0.18)]"
        disabled={isConnecting}
      >
        {isConnecting ? 'Connecting...' : 'Connect Wallet'}
      </button>
    </div>
  );
};

// --- DesktopTopNav ---
export const DesktopTopNav = () => {
  const pathname = usePathname();
  const links = [
    { href: '/contacts',     label: 'Contacts' },
    { href: '/send',         label: 'Send'     },
    { href: '/swap',         label: 'Swap'     },
    { href: '/transactions', label: 'Activity' },
    { href: '/points',       label: 'Points'   },
    { href: '/settings',     label: 'Settings' },
  ];
  return (
    <header className="hidden min-[900px]:flex items-center justify-between px-4 lg:px-8 py-4 border-b border-[#1E3A5F]/20 sticky top-0 z-50 bg-[#16334F]">
      <BrandLogo dark />
      <nav className="flex items-center gap-1">
        {links.map(({ href, label }) => {
          const isActive = pathname === href || (href === '/swap' && pathname.startsWith('/swap'));
          return (
            <Link
              key={href}
              href={href}
              className={`px-3 lg:px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-[#FFE3EE] text-[#B4236B] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <WalletHeader />
    </header>
  );
};

// --- Button ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const Button = ({ children, variant = 'primary', className = '', ...props }: any) => {
  const variantClass = variant === 'primary'
    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-[0_10px_24px_rgba(109,93,246,0.16)]'
    : variant === 'tonal'
      ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
      : 'bg-[var(--md-sys-color-surface-variant)] text-[var(--md-sys-color-on-surface-variant)]';

  return (
    <button className={`px-5 py-3 rounded-2xl font-semibold transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2 ${variantClass} ${className}`} {...props}>
      {children}
    </button>
  );
};

// --- Card ---
export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-[28px] border border-[#E7E5F6] bg-white p-5 shadow-[0_8px_24px_rgba(79,70,229,0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(79,70,229,0.08)] ${className}`}>
    {children}
  </div>
);

// --- Input ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const Input = ({ label, ...props }: any) => (
  <div className="flex w-full flex-col gap-2">
    {label && <label className="ml-1 text-sm font-medium text-[#5A6178]">{label}</label>}
    <input className="w-full rounded-2xl border border-[#E7E5F6] bg-[#F6F5FF] px-4 py-3 text-[var(--md-sys-color-on-surface)] outline-none transition-all duration-200 focus:border-[var(--md-sys-color-primary)]" {...props} />
  </div>
);

// --- SearchBar ---
export const SearchBar = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <div className="sticky top-0 z-10 bg-[var(--md-sys-color-background)] pb-2 pt-2">
    <div className="flex items-center gap-3 rounded-[20px] border border-[#E7E5F6] bg-[#F6F5FF] px-4 py-3 shadow-[0_6px_18px_rgba(79,70,229,0.04)]">
      <Search className="h-5 w-5 text-[#5A6178]" />
      <input
        type="text"
        placeholder="Search contacts"
        className="w-full border-none bg-transparent text-[var(--md-sys-color-on-surface)] outline-none placeholder:text-[#5A6178]"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  </div>
);

// --- WalletCard ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const WalletCard = ({ wallet }: { wallet: any }) => {
  const providerColors: Record<string, string> = {
    'Bitget Wallet': 'text-[#6D5DF6] bg-[#EDEBFF]',
    'MetaMask': 'text-[#FF7A59] bg-[#FFF0EA]',
    'Phantom': 'text-[#4DA3FF] bg-[#EAF4FF]',
  };
  const color = providerColors[wallet.provider] || 'text-[#5A6178] bg-[#F3F2FF]';

  return (
    <Card className="mb-3 flex items-center justify-between">
      <div className="flex items-center gap-4">
        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${color}`}>
          <Wallet className="h-6 w-6" />
        </div>
        <div>
          <div className="font-semibold text-[var(--md-sys-color-on-surface)]">{wallet.name}</div>
          <div className="text-xs text-[#5A6178]">{wallet.provider} • {wallet.address}</div>
        </div>
      </div>
      {wallet.isDefault && (
        <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-primary-container)]">
          Default
        </span>
      )}
    </Card>
  );
};

// --- TransactionCard ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const TransactionCard = ({ tx }: { tx: any }) => (
  <div className="flex items-center justify-between border-b border-[#E7E5F6] p-4 last:border-0 transition-colors hover:bg-[#F9FAFB]">
    <div className="flex items-center gap-4">
      <div className={`flex h-10 w-10 items-center justify-center rounded-full ${tx.type === 'sent' ? 'bg-[#FDECEC] text-[#D64545]' : 'bg-[#EAF4FF] text-[#4DA3FF]'}`}>
        {tx.type === 'sent' ? <ArrowUpRight className="h-5 w-5" /> : <ArrowDownLeft className="h-5 w-5" />}
      </div>
      <div>
        <div className="font-medium text-[var(--md-sys-color-on-surface)]">{tx.contact || 'Unknown'}</div>
        <div className="text-xs text-[#5A6178]">{tx.date} • {tx.wallet}</div>
      </div>
    </div>
    <div className="text-right">
      <div className={`font-semibold ${tx.type === 'sent' ? 'text-[var(--md-sys-color-on-surface)]' : 'text-[#4DA3FF]'}`}>
        {tx.type === 'sent' ? '-' : '+'}{tx.amount}
      </div>
      <div className={`text-[10px] font-semibold uppercase ${tx.status === 'Success' ? 'text-[#4DA3FF]' : 'text-[#D64545]'}`}>{tx.status}</div>
    </div>
  </div>
);

// --- HealthBadge ---
export const HealthBadge = ({ label }: { label: string }) => {
  const colors: Record<string, string> = {
    Verified: 'bg-[#EAF4FF] text-[#1C4C80]',
    'Smart Contract': 'bg-[#EDEBFF] text-[#2F2A6B]',
    Exchange: 'bg-[#FFF0EA] text-[#8A3B1E]',
    'Fresh Wallet': 'bg-[#FFF0EA] text-[#8A3B1E]',
    'Suspicious Activity': 'bg-[#FDECEC] text-[#6B1F1F]',
    Active: 'bg-[#EAF4FF] text-[#1C4C80]',
    'EOA Wallet': 'bg-[#EDEBFF] text-[#2F2A6B]',
  };
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium ${colors[label] || 'bg-[#F3F2FF] text-[#5A6178]'}`}>
      {label}
    </span>
  );
};

// --- SectionHeader ---
export const SectionHeader = ({ title, action }: { title: string; action?: ReactNode }) => (
  <div className="mb-3 mt-8 flex items-center justify-between px-1">
    <h3 className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#5A6178]">{title}</h3>
    {action}
  </div>
);

// --- BottomNavigation ---
export const BottomNavigation = () => {
  const pathname = usePathname();
  const { isCheckInAvailable } = usePoints();
  const links = [
    { href: '/contacts',     label: 'Contacts', icon: User          },
    { href: '/send',         label: 'Send',     icon: ArrowUpRight  },
    { href: '/swap',         label: 'Swap',     icon: ArrowLeftRight},
    { href: '/transactions', label: 'Activity', icon: ReceiptText   },
    { href: '/points',       label: 'Points',   icon: Star          },
    { href: '/settings',     label: 'Settings', icon: Settings      },
  ];

  return (
    <nav
      aria-label="Main"
      className="min-[900px]:hidden fixed bottom-0 left-0 z-50 flex w-full items-center justify-around gap-0.5 border-t border-white/10 bg-[#16334F] px-1.5 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(22,51,79,0.35)]"
    >
      {links.map(({ href, label, icon: Icon }) => {
        const isActive = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-2 transition-colors duration-200 active:scale-95 ${
              isActive
                ? 'bg-[#FFE3EE] text-[#B4236B] shadow-[0_2px_10px_rgba(255,160,200,0.35)]'
                : 'text-white hover:bg-white/10'
            }`}
          >
            <span className="relative">
              <Icon className="h-5 w-5" />
              {href === '/points' && isCheckInAvailable && (
                <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[#F43F5E] ring-2 ring-[#16334F]" />
              )}
            </span>
            <span className="w-full truncate text-center text-[10px] font-semibold leading-tight">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
};

// --- FAB ---
export const FAB = ({ href }: { href: string }) => (
  <Link href={href} className="fixed bottom-24 right-6 z-40 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-[0_10px_24px_rgba(109,93,246,0.24)] transition-all duration-200 active:scale-90">
    <Plus className="h-7 w-7" />
  </Link>
);
