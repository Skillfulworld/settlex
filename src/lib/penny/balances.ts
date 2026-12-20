// Reads the connected wallet's token balances straight from Arc Mainnet (read-only).

const ARC_RPC = 'https://rpc.mainnet.arc.io';

const TOKENS = [
  { symbol: 'USDC', address: '0x3600000000000000000000000000000000000000', decimals: 6 },
  { symbol: 'EURC', address: '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1', decimals: 6 },
  { symbol: 'cirBTC', address: '0x1E0049783F008A0085193E00003D00cd54003c71', decimals: 8 },
];

export interface TokenBalance { symbol: string; amount: string }

async function balanceOf(token: string, wallet: string, decimals: number): Promise<string | null> {
  const data = '0x70a08231' + wallet.slice(2).toLowerCase().padStart(64, '0');
  try {
    const res = await fetch(ARC_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: token, data }, 'latest'] }),
    });
    const json = await res.json();
    if (typeof json.result !== 'string' || json.result === '0x') return '0';
    const raw = BigInt(json.result);
    const whole = raw / BigInt(10) ** BigInt(decimals);
    const frac = (raw % BigInt(10) ** BigInt(decimals)).toString().padStart(decimals, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : `${whole}`;
  } catch {
    return null;
  }
}

export async function readBalances(wallet: string): Promise<TokenBalance[]> {
  const rows = await Promise.all(TOKENS.map(async (t) => ({ symbol: t.symbol, amount: await balanceOf(t.address, wallet, t.decimals) })));
  return rows.filter((r): r is TokenBalance => r.amount !== null);
}
