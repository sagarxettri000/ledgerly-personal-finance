import {
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";

type ScryptFn = (
  password: string,
  salt: string,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const scrypt = promisify(scryptCb) as unknown as ScryptFn;

/**
 * Password hashing with scrypt.
 * Parameters are stored alongside the hash so they can be upgraded later.
 */
const N = 32768;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;

export const MAX_PASSWORD_LENGTH = 200;
export const MIN_PASSWORD_LENGTH = 10;

export async function hashPassword(password: string): Promise<string> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error("Password is too long");
  }
  const salt = randomBytes(16).toString("base64");
  const derived = await scrypt(password, salt, KEY_LENGTH, {
    N,
    r: R,
    p: P,
    maxmem: 128 * 1024 * 1024,
  });
  return `scrypt$${N}$${R}$${P}$${salt}$${derived.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, nRaw, rRaw, pRaw, salt, hash] = stored.split("$");
    if (scheme !== "scrypt" || !nRaw || !rRaw || !pRaw || !salt || !hash) return false;
    const derived = await scrypt(password, salt, KEY_LENGTH, {
      N: Number(nRaw),
      r: Number(rRaw),
      p: Number(pRaw),
      maxmem: 128 * 1024 * 1024,
    });
    const expected = Buffer.from(hash, "base64");
    if (expected.length !== derived.length) return false;
    return timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

/** Password strength requirement shared by UI and server validation. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) return "Password is too long";
  if (!/[a-zA-Z]/.test(password)) return "Include at least one letter";
  if (!/[0-9]/.test(password)) return "Include at least one number";
  return null;
}
