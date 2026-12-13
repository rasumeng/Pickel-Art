const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * Short random id. Uses getRandomValues (available in insecure browser
 * contexts too, unlike crypto.randomUUID) so it works over plain LAN http.
 */
export function newId(prefix = ""): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return prefix ? `${prefix}_${out}` : out;
}
