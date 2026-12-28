import { describe, it, expect, afterEach } from "vitest";
import {
  createSessionToken,
  isPinProtectionEnabled,
  verifyCronBearer,
  verifyPinMatch,
  verifySessionToken,
} from "@/lib/auth";

describe("Autenticação leve por PIN e CRON_SECRET", () => {
  const origPin = process.env.APP_PIN;
  const origCron = process.env.CRON_SECRET;

  afterEach(() => {
    if (origPin === undefined) delete process.env.APP_PIN;
    else process.env.APP_PIN = origPin;
    if (origCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = origCron;
  });

  it("libera acesso sem atrito quando APP_PIN não está definido", async () => {
    delete process.env.APP_PIN;
    expect(isPinProtectionEnabled()).toBe(false);
    expect(verifyPinMatch("qualquer")).toBe(true);
    expect(await verifySessionToken(undefined)).toBe(true);
  });

  it("valida PIN, assina e verifica cookie HMAC-SHA256 quando APP_PIN está ativo", async () => {
    process.env.APP_PIN = "281226";
    expect(isPinProtectionEnabled()).toBe(true);
    expect(verifyPinMatch("281226")).toBe(true);
    expect(verifyPinMatch("000000")).toBe(false);

    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    expect(await verifySessionToken(`${token}tampered`)).toBe(false);
    expect(await verifySessionToken(undefined)).toBe(false);
  });

  it("autoriza /api/automations via Authorization: Bearer CRON_SECRET", () => {
    process.env.CRON_SECRET = "meu-cron-super-secreto";
    expect(verifyCronBearer("Bearer meu-cron-super-secreto")).toBe(true);
    expect(verifyCronBearer("Bearer errado")).toBe(false);
    expect(verifyCronBearer(null)).toBe(false);
  });
});
