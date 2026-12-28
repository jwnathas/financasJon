export const SESSION_COOKIE_NAME = "finops_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 dias

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(new Uint8Array(sig));
}

function getSigningSecret(pin: string): string {
  return process.env.SESSION_SECRET?.trim() || `finops-pin-key::${pin}`;
}

export function isPinProtectionEnabled(): boolean {
  return Boolean(process.env.APP_PIN?.trim());
}

export function verifyPinMatch(candidate: string): boolean {
  const configured = process.env.APP_PIN?.trim();
  if (!configured) return true;
  return timingSafeEqualStr(candidate.trim(), configured);
}

export async function createSessionToken(nowMs = Date.now()): Promise<string> {
  const pin = process.env.APP_PIN?.trim() || "local";
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = `v1.${exp}`;
  const sig = await hmacSha256Hex(getSigningSecret(pin), payload);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  token: string | undefined | null,
  nowMs = Date.now()
): Promise<boolean> {
  const pin = process.env.APP_PIN?.trim();
  if (!pin) return true;
  if (!token) return false;

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(nowMs / 1000)) return false;

  const payload = `${parts[0]}.${parts[1]}`;
  const expectedSig = await hmacSha256Hex(getSigningSecret(pin), payload);
  return timingSafeEqualStr(parts[2], expectedSig);
}

export function verifyCronBearer(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authHeader) return false;
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) return false;
  const token = authHeader.slice(prefix.length).trim();
  return timingSafeEqualStr(token, secret);
}

export const SESSION_MAX_AGE = SESSION_TTL_SECONDS;
