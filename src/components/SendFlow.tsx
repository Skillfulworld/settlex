"use client";
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui';
import { useWallet, getAppKitInstance, isArcMainnetChainId } from '@/context/WalletContext';
import { BridgeChain } from '@circle-fin/app-kit';
import { Send, CheckCircle2, ExternalLink, Copy, AlertCircle } from 'lucide-react';

type Wallet = { id: string; address?: string; name?: string; provider?: string; [key: string]: unknown };
type Recipient = { name: string; address?: string; wallets?: Wallet[] };

export const SendFlow = ({
  recipient,
  onClose,
  onTransactionComplete,
}: {
  recipient: Recipient;
  onClose: () => void;
  onTransactionComplete: (tx: { id: string; amount: string; status: string }) => void;
}) => {
  const { adapter, walletAddress, walletName, chainId, isConnected, connectWallet, refreshChain, switchToArcMainnet } = useWallet();
  const [sendStep, setSendStep] = useState<'disconnected' | 'network' | 'review' | 'sending' | 'success' | 'error'>('network');
  const [amount, setAmount] = useState('');
  const [manualAddress] = useState(recipient.address || '');
  const [selectedWalletId, setSelectedWalletId] = useState('');
  const [estimatedGas, setEstimatedGas] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [explorerUrl, setExplorerUrl] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  const wallets: Wallet[] = recipient.wallets || [{ id: 'manual', address: manualAddress, name: 'Manual Address' }];
  const selectedWallet = wallets.find((w) => w.id === selectedWalletId) || wallets[0];

  useEffect(() => {
    const init = async () => {
      setSelectedWalletId(wallets[0]?.id || '');
      if (!isConnected || !adapter || !walletAddress) {
        setSendStep('disconnected');
        return;
      }
      const currentChain = chainId || (await refreshChain());
      if (!isArcMainnetChainId(currentChain)) {
        setSendStep('network');
        return;
      }
      setSendStep('review');
    };
    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchNetwork = async () => {
    setIsWorking(true);
    setSendError(null);
    try {
      const result = await switchToArcMainnet();
      if (result.ok) {
        setSendStep('review');
      } else {
        setSendStep('error');
        setSendError(result.error || 'Arc Mainnet could not be activated.');
      }
    } catch {
      setSendStep('error');
      setSendError('The network switch failed. Please try again.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleConfirmSend = async () => {
    if (!adapter || !walletAddress) {
      setSendStep('error');
      setSendError('Connect your wallet before sending funds.');
      return;
    }
    setIsWorking(true);
    setSendError(null);
    setSendStep('sending');
    try {
      const kit = getAppKitInstance();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sendParams: any = {
        from: { adapter, chain: BridgeChain.Arc },
        to: selectedWallet?.address || manualAddress || walletAddress,
        amount,
        token: 'USDC',
      };
      // Estimate gas for display before sending (best effort)
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const estimate = await kit.estimateSend(sendParams) as any;
        setEstimatedGas(estimate?.fee ? `${estimate.fee} wei` : null);
      } catch {
        setEstimatedGas(null);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await kit.send(sendParams) as any;
      const nextTxHash: string | null = result?.txHash || result?.transactionHash || null;
      const nextExplorerUrl: string | null = result?.explorerUrl || result?.explorer?.url || null;
      onTransactionComplete({
        id: nextTxHash || `tx-${Date.now()}`,
        amount: `${amount} USDC`,
        status: 'Success',
      });
      setTxHash(nextTxHash);
      setExplorerUrl(nextExplorerUrl);
      setSendStep('success');
    } catch (err: unknown) {
      setSendStep('error');
      setSendError(`Send failed: ${(err as Error)?.message || 'Unknown error'}`);
    } finally {
      setIsWorking(false);
    }
  };

  const handleCopyHash = async () => {
    if (!txHash) return;
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1500);
    } catch (err: unknown) {
      console.error('Failed to copy tx hash', err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-[32px] border border-[#E7E5F6] bg-white p-6 shadow-[0_16px_40px_rgba(79,70,229,0.16)]">
        <div className="mb-4 flex items-center justify-between flex-shrink-0">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#5A6178]">Send USDC</div>
            <h2 className="text-xl font-semibold text-[#1C1C1E]">
              {sendStep === 'success'
                ? 'Transaction Sent'
                : sendStep === 'review'
                ? 'Review Transaction'
                : sendStep === 'sending'
                ? 'Sending'
                : sendStep === 'error'
                ? 'Unable to Continue'
                : sendStep === 'disconnected'
                ? 'Unable to Continue'
                : 'Switch to Arc Mainnet'}
            </h2>
          </div>
          <button onClick={onClose} className="rounded-full border border-[#E7E5F6] bg-[#F6F5FF] px-3 py-2 text-sm font-medium text-[#1C1C1E]">
            Close
          </button>
        </div>

        <div className="flex-grow overflow-y-auto pr-2">
          {sendStep === 'disconnected' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4 text-sm leading-6 text-[#1C1C1E]">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#6D5DF6]" />
                <span>Connect your wallet before sending funds.</span>
              </div>
              <Button className="w-full" onClick={async () => {
                await connectWallet();
                // Re-check connection after connect attempt
                if (isConnected && adapter && walletAddress) {
                  const currentChain = chainId || (await refreshChain());
                  if (!isArcMainnetChainId(currentChain)) {
                    setSendStep('network');
                  } else {
                    setSendStep('review');
                  }
                }
              }}>
                Connect Wallet
              </Button>
            </div>
          )}

          {sendStep === 'network' && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4 text-sm leading-6 text-[#1C1C1E]">
                Arc Mainnet is required to send USDC. This will move real funds.
              </div>
              <Button className="w-full" onClick={handleSwitchNetwork} disabled={isWorking}>
                {isWorking ? 'Switching…' : 'Switch to Arc Mainnet'}
              </Button>
            </div>
          )}

          {sendStep === 'review' && (
            <div className="space-y-4">
              <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4">
                <div className="text-sm font-semibold text-[#5A6178]">Recipient</div>
                <div className="mt-1 font-semibold text-[#1C1C1E]">{recipient.name}</div>
                <div className="text-sm text-[#5A6178]">{selectedWallet?.address || manualAddress || 'No wallet address available'}</div>
              </div>

              {recipient.wallets && (
                <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4">
                  <div className="mb-2 text-sm font-semibold text-[#5A6178]">Selected wallet</div>
                  <select
                    value={selectedWalletId}
                    onChange={(e) => setSelectedWalletId(e.target.value)}
                    className="w-full rounded-2xl border border-[#E7E5F6] bg-white px-3 py-2 text-sm text-[#1C1C1E] outline-none"
                  >
                    {recipient.wallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>{wallet.name || wallet.provider}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4">
                <div className="mb-2 flex items-center justify-between text-sm font-semibold text-[#5A6178]">
                  <span>Amount</span>
                  <span>Token</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-2xl border border-[#E7E5F6] bg-white px-3 py-2 text-lg font-semibold text-[#1C1C1E] outline-none"
                  />
                  <div className="rounded-2xl bg-[#EDEBFF] px-3 py-2 text-sm font-semibold text-[#6D5DF6]">USDC</div>
                </div>
              </div>

              <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4 text-sm text-[#1C1C1E]">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[#5A6178]">Estimated gas</span>
                  <span className="font-semibold">{estimatedGas || 'Computed on send'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5A6178]">Source wallet</span>
                  <span className="font-semibold">{walletName || 'Connected Wallet'}</span>
                </div>
              </div>
            </div>
          )}

          {sendStep === 'sending' && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EDEBFF] text-[#6D5DF6]">
                <Send className="h-6 w-6" />
              </div>
              <div className="text-lg font-semibold text-[#1C1C1E]">Broadcasting your transaction</div>
              <div className="text-sm leading-6 text-[#5A6178]">Please keep this window open while Circle AppKit completes the transfer.</div>
            </div>
          )}

          {sendStep === 'success' && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#EAF4FF] text-[#4DA3FF]">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div className="text-lg font-semibold text-[#1C1C1E]">Transaction sent successfully</div>
              <div className="rounded-[24px] border border-[#E7E5F6] bg-[#F6F5FF] p-4 text-sm text-[#5A6178] break-all">
                {txHash || 'No transaction hash returned.'}
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                {explorerUrl ? (
                  <a href={explorerUrl} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#EDEBFF] px-4 py-3 text-sm font-semibold text-[#6D5DF6]">
                    <ExternalLink className="h-4 w-4" />
                    View on Arc Explorer
                  </a>
                ) : null}
                <button onClick={handleCopyHash} className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-[#E7E5F6] bg-white px-4 py-3 text-sm font-semibold text-[#1C1C1E]">
                  <Copy className="h-4 w-4" />
                  {copiedHash ? 'Copied' : 'Copy Transaction Hash'}
                </button>
              </div>
              <Button className="w-full" onClick={onClose}>
                Done
              </Button>
            </div>
          )}

          {sendStep === 'error' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-[24px] border border-[#F9D7D7] bg-[#FDECEC] p-4 text-sm leading-6 text-[#6B1F1F]">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{sendError || 'The transaction could not be completed.'}</span>
              </div>
              <Button className="w-full" onClick={() => {
                if (!isConnected) { setSendStep('disconnected'); }
                else { setSendStep('network'); }
              }}>Try Again</Button>
            </div>
          )}
        </div>

        {sendStep === 'review' && (
          <div className="mt-4 flex gap-3 flex-shrink-0">
            <Button variant="tonal" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button className="flex-1" onClick={handleConfirmSend} disabled={isWorking}>
              {isWorking ? 'Sending…' : 'Confirm Send'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
