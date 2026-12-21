/**
 * What Penny can really do right now. Each flag is switched on only when that feature is built
 * and tested. The greeting and Penny's own rules are generated from this list, so she never
 * promises something that does not exist yet.
 */
export const PENNY_FEATURES = {
  history: true,   // answer questions about the user's recent transactions
  balances: true,  // answer questions about the user's token balances
  send: true,      // prepare a send to a saved contact (user confirms on a card, then in the wallet)
  swap: true,      // prepare a swap with a live quote (user confirms on a card, then in the wallet)
  bridge: true,    // prepare a USDC bridge (user confirms on a card, then each step in the wallet)
  checkin: true,   // prepare the daily points check-in (user confirms on a card, then in the wallet)
  points: true,    // tell the user their points total and streak
  contacts: true,  // count the user's saved contacts and show a contact's wallet addresses on a card
} as const;

export type PennyFeature = keyof typeof PENNY_FEATURES;
