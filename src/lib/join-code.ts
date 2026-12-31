/**
 * Join codes: 10 characters from an alphabet with no look-alikes (no 0/O, 1/I/L),
 * drawn from a cryptographic source with rejection sampling (no modulo bias).
 */
export const JOIN_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const JOIN_CODE_LENGTH = 10;
export const JOIN_CODE_PATTERN = new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`);

export function generateJoinCode(length = JOIN_CODE_LENGTH): string {
  const n = JOIN_CODE_ALPHABET.length;
  const limit = 256 - (256 % n); // reject bytes that would bias the result
  let out = "";
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < limit && out.length < length) out += JOIN_CODE_ALPHABET[b % n];
    }
  }
  return out;
}

/** Accept lower case and stray spaces or dashes from people typing a code. */
export function normaliseJoinCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}
