/**
 * What Penny can really do right now. Each flag is switched on only when that feature is built
 * and tested. The greeting and Penny's own rules are generated from this list, so she never
 * promises something that does not exist yet.
 */
export const PENNY_FEATURES = {
  history: true,   // answer questions about the user's recent transactions
  balances: true,  // answer questions about the user's token balances
  send: false,     // prepare a send to a saved contact
  swap: false,     // prepare a swap quote
  bridge: false,   // prepare a bridge
} as const;

export type PennyFeature = keyof typeof PENNY_FEATURES;
