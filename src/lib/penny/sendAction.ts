/**
 * The one thing Penny's AI can ask for when sending: "prepare_send". It does NOT send anything.
 * The browser turns it into a card that the user must confirm, and then confirm again in their wallet.
 *
 * The AI never writes a wallet address. It names a saved contact, or points at an address the
 * user typed using a placeholder (ADDRESS_1, ADDRESS_2 ...) that only the browser can resolve.
 */

export interface SendAction {
  type: 'prepare_send';
  /** A contact name as the user said it, or a placeholder such as ADDRESS_1 */
  recipient: string;
  /** Decimal string, at most 6 decimals */
  amount: string;
  token: 'USDC';
}

export const ADDRESS_PATTERN = /0x[a-fA-F0-9]{40}/g;
export const PLACEHOLDER_RE = /^ADDRESS_(\d{1,2})$/;

export function validateSendArgs(
  args: Record<string, unknown>,
): { ok: true; action: SendAction } | { ok: false; reason: string } {
  // recipient
  const rawRecipient = typeof args.recipient === 'string' ? args.recipient : '';
  const recipient = rawRecipient.replace(/[\u0000-\u001f\u007f<>`{}\[\]\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!recipient) return { ok: false, reason: 'missing_recipient' };
  if (/0x[a-fA-F0-9]{6,}/.test(recipient)) return { ok: false, reason: 'address_not_allowed' };
  const placeholder = recipient.toUpperCase();
  const finalRecipient = PLACEHOLDER_RE.test(placeholder) ? placeholder : recipient;

  // amount
  const rawAmount = typeof args.amount === 'number' ? String(args.amount) : typeof args.amount === 'string' ? args.amount.trim() : '';
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(rawAmount)) return { ok: false, reason: 'invalid_amount' };
  const n = Number(rawAmount);
  if (!(n > 0)) return { ok: false, reason: 'invalid_amount' };
  if (n > 1_000_000_000) return { ok: false, reason: 'amount_too_large' };
  const amount = rawAmount.includes('.') ? rawAmount.replace(/0+$/, '').replace(/\.$/, '') : rawAmount;

  // token (USDC only for now)
  const token = typeof args.token === 'string' && args.token.trim() ? args.token.trim().toUpperCase() : 'USDC';
  if (token !== 'USDC') return { ok: false, reason: 'unsupported_token' };

  return { ok: true, action: { type: 'prepare_send', recipient: finalRecipient, amount, token: 'USDC' } };
}
