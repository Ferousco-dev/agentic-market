// The owner's password is kept only as a salted, slow hash.
// Risk on record: SEC-8 asks for Argon2id, which needs an outside package.
// Until one is approved this uses PBKDF2-SHA256, built into the platform.

const ITERATIONS = 100_000;
const KEY_BITS = 256;

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, KEY_BITS);
  return new Uint8Array(bits);
}

export const MIN_PASSWORD_LENGTH = 12;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return ["pbkdf2", ITERATIONS, toBase64(salt), toBase64(hash)].join(":");
}

export async function passwordMatches(password: string, stored: unknown): Promise<boolean> {
  if (typeof stored !== "string" || typeof password !== "string" || password.length === 0) return false;
  const [scheme, rounds, salt, hash] = stored.split(":");
  const iterations = Number(rounds);
  if (scheme !== "pbkdf2" || !Number.isInteger(iterations) || iterations < ITERATIONS || iterations > 1_000_000 || !salt || !hash) return false;
  let wanted: Uint8Array;
  let given: Uint8Array;
  try {
    wanted = fromBase64(hash);
    given = await derive(password, fromBase64(salt), iterations);
  } catch {
    return false;
  }
  if (wanted.length !== given.length) return false;
  let difference = 0;
  for (let i = 0; i < wanted.length; i++) difference |= wanted[i] ^ given[i];
  return difference === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newSessionToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
