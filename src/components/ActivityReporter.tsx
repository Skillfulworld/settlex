"use client";

import { useEffect } from 'react';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { installActivityReporter, setReporterToken } from '@/lib/ledger/reporter';

/** Invisible. Reports SettleX transactions to the verified ledger (see lib/ledger/reporter.ts). */
export function ActivityReporter() {
  const { walletProvider } = useWallet();
  const { sessionToken } = useAuth();

  useEffect(() => { setReporterToken(sessionToken ?? null); }, [sessionToken]);
  useEffect(() => { if (walletProvider) installActivityReporter(walletProvider); }, [walletProvider]);

  return null;
}
