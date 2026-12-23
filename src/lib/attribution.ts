/**
 * On-chain attribution for SettleX transactions (ERC-8021, schema 2).
 *
 * A short suffix is appended to the calldata of the transactions SettleX builds
 * itself. Contracts ignore trailing bytes, so behavior is unchanged, but anyone
 * (including the Arc team) can read the suffix from a transaction's input data
 * and see it was made through SettleX.
 *
 *   suffix = cbor({"a": "settlex"}) | cborLength (2 bytes) | schemaId (0x02) | marker (16 bytes)
 *
 * STATUS: currently switched OFF (ATTRIBUTION_ENABLED = false). While off, nothing is appended and every
 * transaction is exactly what it was before. It can be switched back on after more real-wallet testing.
 *
 * ERC-8021 is a draft standard. Only transactions whose calldata SettleX fully
 * controls are tagged. Peach swaps are NOT tagged: their calldata is signed by
 * Peach and a tag makes the router reject it. Circle App Kit sends/bridges can't
 * be tagged either (the SDK builds the transaction), so those are covered by the
 * verified ledger instead.
 */

export type Hex = `0x${string}`;

/** Master switch. When false, no transaction is tagged. */
export const ATTRIBUTION_ENABLED = false;

export const ATTRIBUTION_CODE = 'settlex';
/** "8021" repeated, as defined by ERC-8021. */
export const ERC8021_MARKER = '80218021802180218021802180218021';

const toHex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

/** Builds the suffix for an application code (ASCII, up to 23 characters). */
export function buildAttributionSuffix(code: string = ATTRIBUTION_CODE): Hex {
  if (!/^[\x21-\x7e]{1,23}$/.test(code) || code.includes(',')) throw new Error('Invalid attribution code');
  const text = Array.from(code).map((c) => c.charCodeAt(0));
  // CBOR: map(1) { "a": text(code) }
  const cbor = [0xa1, 0x61, 0x61, 0x60 + text.length, ...text];
  const len = cbor.length;
  return ('0x' + toHex(cbor) + toHex([len >> 8, len & 0xff]) + '02' + ERC8021_MARKER) as Hex;
}

/** The suffix for SettleX, ready to append. Undefined while tagging is switched off. */
export const ATTRIBUTION_SUFFIX: Hex | undefined = ATTRIBUTION_ENABLED ? buildAttributionSuffix() : undefined;

/** Returns calldata with the SettleX suffix appended (no-op if already tagged). */
export function withAttribution(data: string): Hex {
  const d = data.startsWith('0x') ? data : '0x' + data;
  if (!ATTRIBUTION_SUFFIX || hasAttribution(d)) return d as Hex;
  return (d + ATTRIBUTION_SUFFIX.slice(2)) as Hex;
}

export interface ParsedAttribution {
  schemaId: number;
  /** Application code (schema 2). */
  app: string | null;
}

/** Reads an ERC-8021 schema-2 suffix from calldata, or null if there isn't one. */
export function parseAttribution(input: string): ParsedAttribution | null {
  const hex = (input.startsWith('0x') ? input.slice(2) : input).toLowerCase();
  if (hex.length < 38 || !hex.endsWith(ERC8021_MARKER)) return null;
  const body = hex.slice(0, hex.length - ERC8021_MARKER.length);
  const schemaId = parseInt(body.slice(-2), 16);
  if (schemaId !== 2) return { schemaId, app: null };
  const rest = body.slice(0, -2);
  if (rest.length < 4) return null;
  const cborLen = parseInt(rest.slice(-4), 16);
  const cborHex = rest.slice(0, -4).slice(-cborLen * 2);
  if (cborHex.length !== cborLen * 2 || cborLen < 4) return null;
  // Minimal reader for {"a": "<text>"}: a1 61 61 6N <N bytes>
  if (!cborHex.startsWith('a16161')) return { schemaId, app: null };
  const t = parseInt(cborHex.slice(6, 8), 16);
  if (t < 0x60 || t > 0x77) return { schemaId, app: null };
  const n = t - 0x60;
  const textHex = cborHex.slice(8, 8 + n * 2);
  if (textHex.length !== n * 2) return { schemaId, app: null };
  let app = '';
  for (let i = 0; i < textHex.length; i += 2) app += String.fromCharCode(parseInt(textHex.slice(i, i + 2), 16));
  return { schemaId, app };
}

export function hasAttribution(input: string, code: string = ATTRIBUTION_CODE): boolean {
  return parseAttribution(input)?.app === code;
}
