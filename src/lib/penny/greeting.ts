import { PENNY_FEATURES } from './features';

/** Penny's first message. Built from what she can really do, so she never over-promises. */
export function buildGreeting(): string {
  const f = PENNY_FEATURES;
  const now: string[] = [];
  const soon: string[] = [];
  (f.swap ? now : soon).push('set up a swap quote');
  (f.bridge ? now : soon).push('line up a bridge to another chain');
  (f.send ? now : soon).push('send USDC to anyone in your contacts');
  (f.checkin ? now : soon).push('check you in for the day');
  if (f.history) now.push('read your transaction history');
  if (f.balances) now.push('check your balances');
  if (f.points) now.push('tell you your points and streak');
  if (f.contacts) now.push("look up a saved contact's wallet address");

  const join = (list: string[]) =>
    list.length <= 1 ? list.join('')
      : list.length === 2 ? `${list[0]} and ${list[1]}`
      : `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;

  const lines = ["Hey, I'm Penny, your SettleX helper!"];
  if (!f.send && !f.swap && !f.bridge) {
    lines.push(`Right now I can ${join(now)}. Try "what did I send this week?" or "what's my USDC balance?"`);
    lines.push(`I'm also learning to ${join(soon)}. Those are coming very soon.`);
  } else {
    lines.push(`I can ${join(now)}. Just tell me what you need, like "send 10 USDC to Alice".`);
    if (soon.length) lines.push(`I'm still learning to ${join(soon)}.`);
  }
  lines.push("I'll always show you the details first, and nothing moves until you confirm it in your wallet.");
  return lines.join('\n\n');
}

export interface Chip { label: string; text: string; send: boolean }

/** Quick-start buttons shown under the greeting. Only features that work are offered. */
export function buildChips(): Chip[] {
  const f = PENNY_FEATURES;
  const chips: Chip[] = [];
  if (f.history) chips.push({ label: 'Show my recent activity', text: 'Show my recent activity', send: true });
  if (f.balances) chips.push({ label: "What's my balance?", text: "What's my balance?", send: true });
  if (f.send) chips.push({ label: 'Send to a contact', text: 'Send 10 USDC to ', send: false });
  if (f.swap) chips.push({ label: 'Get a swap quote', text: 'Swap 10 USDC to EURC', send: false });
  if (f.bridge) chips.push({ label: 'Bridge USDC', text: 'Bridge 10 USDC to Base', send: false });
  if (f.checkin) chips.push({ label: 'Check in for today', text: 'Check me in for today', send: true });
  if (f.points) chips.push({ label: 'My points', text: 'How many points do I have?', send: true });
  return chips;
}

/** Greeting for visitors on the landing page (no wallet, no account). */
export function buildVisitorGreeting(): string {
  const f = PENNY_FEATURES;
  const inApp = ['send USDC to your contacts', 'swap', 'bridge'];
  if (f.history) inApp.push('chat with me about your own activity');
  const join = (list: string[]) => `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;
  return [
    "Hey, I'm Penny, SettleX's friendly helper!",
    'Ask me anything about SettleX: what it does, who is behind it, how much it costs, and where it is heading. Try "What is SettleX?" or "Who built it?"',
    `For the full services, launch the app. That's where you can ${join(inApp)}.`,
  ].join('\n\n');
}

export function buildVisitorChips(): Chip[] {
  return [
    { label: 'What is SettleX?', text: 'What is SettleX?', send: true },
    { label: 'Who built it?', text: 'Who built SettleX?', send: true },
    { label: "What's the vision?", text: "What's the vision for SettleX?", send: true },
    { label: 'What are the fees?', text: 'What are the fees?', send: true },
  ];
}
