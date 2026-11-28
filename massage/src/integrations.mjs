/**
 * Provider adapters. All network calls are optional: without credentials the
 * functions return explicit dry-run results so the demo never touches a real
 * phone number, inbox or CRM.
 */

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value || ""));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function safeEqual(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

async function hmac(secret, data, algorithm) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(data)));
}

export async function verifyTwilioSignature(url, params, signature, authToken) {
  if (!authToken || !signature) return false;
  const entries = params instanceof URLSearchParams
    ? [...params.entries()]
    : Object.entries(params || {});
  const sorted = entries.sort(([a], [b]) => a.localeCompare(b));
  const data = String(url) + sorted.map(([key, value]) => `${key}${value}`).join("");
  const expected = bytesToBase64(await hmac(authToken, data, "SHA-1"));
  return expected === String(signature);
}

export async function verifyStripeSignature(raw, header, secret, nowMs = Date.now()) {
  if (!secret || !header) return false;
  const parts = String(header).split(",").reduce((acc, part) => {
    const index = part.indexOf("=");
    if (index > 0) acc[part.slice(0, index)] = part.slice(index + 1);
    return acc;
  }, {});
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp)) return false;
  if (Math.abs(nowMs - timestamp * 1000) > 300000) return false;
  const expected = bytesToHex(await hmac(secret, `${timestamp}.${raw}`, "SHA-256"));
  return expected === String(parts.v1 || "");
}

/** Shared-token fallback for generic CRM/calendar webhooks and local demos. */
export function verifySharedToken(request, secret) {
  if (!secret) return false;
  const header = request.headers.get("x-webhook-token") || "";
  const query = new URL(request.url).searchParams.get("token") || "";
  return safeEqual(header || query, secret);
}

/**
 * Telnyx Ed25519 webhook verification. `publicKeySpkiB64` is the base64 DER
 * SPKI public key published by Telnyx (or pinned by the operator).
 */
export async function verifyTelnyxSignature(rawBody, signatureB64, timestamp, publicKeySpkiB64, nowMs = Date.now()) {
  if (!signatureB64 || !timestamp || !publicKeySpkiB64) return false;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(nowMs - seconds * 1000) > 300000) return false;
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      base64ToBytes(publicKeySpkiB64),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      base64ToBytes(signatureB64),
      new TextEncoder().encode(`${timestamp}.${rawBody}`),
    );
  } catch {
    return false;
  }
}

async function postJson(url, payload, headers = {}) {
  if (!url) return { ok: true, mode: "dry-run", payload };
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
  return { ok: response.ok, mode: "live", status: response.status };
}

export function sendSms(env, { to, body }) {
  if (!env?.TWILIO_ACCOUNT_SID || !env?.TWILIO_AUTH_TOKEN || !env?.TWILIO_FROM_NUMBER) {
    return Promise.resolve({ ok: true, mode: "dry-run", to, body });
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
  const form = new URLSearchParams({ To: String(to), From: env.TWILIO_FROM_NUMBER, Body: String(body) });
  const authorization = `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`;
  return fetch(url, {
    method: "POST",
    headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
    body: form,
  }).then((response) => ({ ok: response.ok, mode: "live", status: response.status }));
}

export function sendTelnyxSms(env, { to, body }) {
  if (!env?.TELNYX_API_KEY || !env?.TELNYX_FROM_NUMBER) {
    return Promise.resolve({ ok: true, mode: "dry-run", to, body });
  }
  return fetch("https://api.telnyx.com/v2/messages", {
    method: "POST",
    headers: { authorization: `Bearer ${env.TELNYX_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.TELNYX_FROM_NUMBER, to: String(to), text: String(body) }),
  }).then((response) => ({ ok: response.ok, mode: "live", status: response.status }));
}

/** Provider-neutral SMS entry point used by the queue consumer. */
export function deliverSms(env, message) {
  const provider = String(env?.SMS_PROVIDER || (env?.TELNYX_API_KEY && !env?.TWILIO_ACCOUNT_SID ? "telnyx" : "twilio")).toLowerCase();
  return provider === "telnyx" ? sendTelnyxSms(env, message) : sendSms(env, message);
}

export function syncCrm(env, payload) {
  return postJson(env?.CRM_WEBHOOK_URL, payload);
}

export function sendLeadEmail(env, payload) {
  return postJson(env?.EMAIL_WEBHOOK_URL, payload);
}

/**
 * Calendar adapter. D1 stores only the secret binding reference; the secret
 * value is resolved from the Worker environment at dispatch time and is never
 * written into the canonical job payload or the event ledger.
 */
export function syncCalendar(env, payload, credentialRef = "CALENDAR_API_KEY") {
  const ref = String(credentialRef || "CALENDAR_API_KEY");
  const apiKey = env?.[ref] ?? env?.SECRETS?.[ref] ?? null;
  const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
  return postJson(env?.CALENDAR_WEBHOOK_URL, payload, headers);
}

export function providerStatus(env = {}) {
  return {
    sms: env.TWILIO_ACCOUNT_SID || env.TELNYX_API_KEY ? "configured" : "dry-run",
    crm: env.CRM_WEBHOOK_URL ? "configured" : "dry-run",
    email: env.EMAIL_WEBHOOK_URL ? "configured" : "dry-run",
    calendar: env.CALENDAR_WEBHOOK_URL ? "configured" : "dry-run",
    ai: env.AI && env.MODEL_ID ? "configured" : "deterministic-demo",
  };
}

export function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
