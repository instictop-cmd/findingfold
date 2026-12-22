// Password and digest primitives for Workers, where node:crypto scrypt is not
// available. PBKDF2-SHA-256 with a high iteration count is a standard,
// Web Crypto-backed alternative; the account's stored format is unchanged
// (16-byte salt, 32-byte derived key).
import { configureAuthCrypto } from '../auth.mjs';

const encoder = new TextEncoder();
// Cloudflare's Web Crypto rejects PBKDF2 above 100,000 iterations.
const iterations = 100_000;

export function configureWorkerCrypto() {
  configureAuthCrypto({
    salt: () => crypto.getRandomValues(new Uint8Array(16)),
    async derive(password, salt) {
      const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
      return new Uint8Array(bits);
    },
    compare(candidate, expected) {
      const a = new Uint8Array(candidate), b = new Uint8Array(expected);
      if (a.length !== b.length) return false;
      let difference = 0;
      for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
      return difference === 0;
    },
    async hash(value) {
      const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
      return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
    },
    // Setup keys are compared synchronously, so derive both digests up front
    // is not possible here; compare the raw values in constant time instead.
    compareSecret(a, b) {
      const left = encoder.encode(a), right = encoder.encode(b);
      if (left.length !== right.length) return false;
      let difference = 0;
      for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
      return difference === 0;
    },
  });
}
