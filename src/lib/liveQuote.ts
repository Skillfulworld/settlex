/** Timing for live swap quotes (one place, so it is easy to tune and to test). */
export const QUOTE_DEBOUNCE_MS = 600;     // wait this long after the last keystroke before asking for a price
export const QUOTE_REFRESH_MS = 12_000;   // refresh the price this often while the screen is open and idle
export const QUOTE_MAX_AGE_MS = 20_000;   // tapping Swap on a price older than this refreshes it first
export const QUOTE_STALE_MS = 30_000;     // a price that could not be refreshed for this long is not safe to use
