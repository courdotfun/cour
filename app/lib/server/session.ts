import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const SESSION_COOKIE = "cour_session";
const NONCE_COOKIE = "cour_siwe_nonce";
const PROD = process.env.NODE_ENV === "production";

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET not set (>=16 chars)");
  return new TextEncoder().encode(s);
}

const base = {
  httpOnly: true,
  secure: PROD,
  sameSite: "lax" as const,
  path: "/",
};

import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";

export interface Session {
  address: string;
  /** The network the wallet signed the SIWE message on. Actions on another chain need a new signature. */
  chainId: number;
}

export async function createSession(address: string, chainId: number): Promise<void> {
  const token = await new SignJWT({ address: address.toLowerCase(), chainId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());
  (await cookies()).set(SESSION_COOKIE, token, { ...base, maxAge: 60 * 60 * 24 * 7 });
}

export async function getSession(): Promise<Session | null> {
  const c = (await cookies()).get(SESSION_COOKIE);
  if (!c) return null;
  try {
    const { payload } = await jwtVerify(c.value, secret());
    const address = typeof payload.address === "string" ? payload.address : null;
    // Sessions issued before multi-chain had no chainId; verify enforced 4663 then.
    const chainId = typeof payload.chainId === "number" ? payload.chainId : DEFAULT_CHAIN_ID;
    return address ? { address, chainId } : null;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function setNonce(nonce: string): Promise<void> {
  (await cookies()).set(NONCE_COOKIE, nonce, { ...base, maxAge: 600 });
}

/** Read and consume (single-use) the SIWE nonce cookie. */
export async function takeNonce(): Promise<string | null> {
  const jar = await cookies();
  const c = jar.get(NONCE_COOKIE);
  if (!c) return null;
  jar.delete(NONCE_COOKIE);
  return c.value;
}
