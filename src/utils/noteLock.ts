/**
 * Salted passphrase/PIN hashing utility for Private / Locked Notes.
 * Uses Web Crypto SHA-256 when available, with a deterministic fallback for non-secure contexts.
 */
export async function hashPassphrase(passphrase: string, noteId: string): Promise<string> {
  const input = `aura-note-lock:${noteId}:${passphrase}`;

  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Deterministic fallback hash for environments without crypto.subtle
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function verifyPassphrase(
  passphrase: string,
  noteId: string,
  expectedHash: string
): Promise<boolean> {
  if (!expectedHash) return false;
  const actual = await hashPassphrase(passphrase, noteId);
  return actual === expectedHash;
}
