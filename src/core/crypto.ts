/**
 * Cryptographic utilities backed by standard Web Crypto API (zero external dependencies, 100% offline).
 * - PBKDF2-SHA256 password hashing with unique 16-byte random salt per user.
 * - Constant-time hex comparison to mitigate timing differences.
 * - SHA-256 integrity checksums for backup export and restore verification.
 * - Cryptographically random UUIDv4 and ephemeral session tokens.
 */

export const DEFAULT_PBKDF2_ITERATIONS = 150_000;
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Formato hexadecimal inválido.');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashPassword(
  password: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<{ hash: string; salt: string; iterations: number }> {
  const saltBytes = new Uint8Array(SALT_BYTE_LENGTH);
  crypto.getRandomValues(saltBytes);
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    DERIVED_KEY_BITS
  );
  return {
    hash: bytesToHex(new Uint8Array(derived)),
    salt: bytesToHex(saltBytes),
    iterations,
  };
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  storedSalt: string,
  iterations: number
): Promise<boolean> {
  if (!storedHash || !storedSalt || !Number.isFinite(iterations) || iterations < 10_000) {
    return false;
  }
  try {
    const saltBytes = hexToBytes(storedSalt);
    const saltCopy = new Uint8Array(saltBytes.length);
    saltCopy.set(saltBytes);
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltCopy,
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      DERIVED_KEY_BITS
    );
    const candidateHex = bytesToHex(new Uint8Array(derived));
    return constantTimeEqual(candidateHex, storedHash.toLowerCase());
  } catch {
    return false;
  }
}

export async function computeSha256Hex(payload: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(payload));
  return bytesToHex(new Uint8Array(digest));
}
