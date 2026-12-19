/**
 * Email channel.
 *
 * Three responsibilities:
 * 1. Inbound: parse raw MIME (Cloudflare Email Routing) or a JSON webhook into
 *    { from, to, subject, text, html, messageId, autoSubmitted }.
 * 2. Templates: render per-specialty email copy with safe interpolated data.
 * 3. Outbound: provider adapters (Cloudflare send_email, Resend, SendGrid,
 *    Mailgun or a generic webhook). Without credentials every send is an
 *    explicit dry-run, matching the SMS path: no network, no inbox touched.
 *
 * Runs in Workerd and plain Node >= 22: no Buffer, no node: imports.
 */

import { safeWebhookUrl } from "./integrations.mjs";

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

/** Accepts "Name <addr@example.com>" or a bare address; returns lowercase or "". */
export function normalizeEmailAddress(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const angled = raw.match(/<([^>]+)>/);
  const candidate = (angled ? angled[1] : raw).trim().replace(/^mailto:/i, "");
  const at = candidate.lastIndexOf("@");
  if (at <= 0) return "";
  const local = candidate.slice(0, at);
  let domain = candidate.slice(at + 1);
  if (/[^\x00-\x7f]/.test(domain)) {
    // IDN domains are stored punycoded so DNS-equivalent senders match.
    try { domain = new URL(`http://${domain}`).hostname; } catch { return ""; }
  }
  const normalized = `${local}@${domain}`;
  return EMAIL_RE.test(normalized) ? normalized.toLowerCase() : "";
}

export function isEmailOptOut(text) {
  const normalized = String(text || "")
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  if (/^(stop|end|quit|cancel|stopall|revoke)$/.test(normalized)) return true;
  if (/^(please )?(stop|quit|end|unsubscribe)( (it|now|please|all|everything|already))*$/.test(normalized)) return true;
  if (/\b(unsubscribe|opt out|optout|remove me|no more emails?|take me off)\b/.test(normalized)) return true;
  if (/\b(stop|quit|end) (the |all )?(emails?|messages?|texts?|mail|contact|contacting|emailing|texting|sending|receiving)\b/.test(normalized)) return true;
  if (/\bdo not (email|text|contact|message)\b/.test(normalized)) return true;
  return false;
}

/**
 * Best-available sender authentication from the Authentication-Results header
 * (added by the receiving mail system). "unknown" when the header is absent, so
 * local and no-DNS deployments keep working; "fail" must never be answered.
 */
export function authenticationVerdict(headers = {}) {
  const get = (name) => (typeof headers?.get === "function" ? headers.get(name) : headers?.[name]) || "";
  const raw = String(get("authentication-results") || "").toLowerCase();
  if (!raw) return "unknown";
  if (/\bdmarc=fail\b/.test(raw)) return "fail";
  if (/\bspf=fail\b/.test(raw) && /\bdkim=fail\b/.test(raw)) return "fail";
  return "pass";
}

/* ------------------------------------------------------------------ */
/* Inbound MIME parsing                                                */
/* ------------------------------------------------------------------ */

function bytesFromBinary(binary) {
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index) & 0xff;
  return bytes;
}

function bytesFromText(text) {
  return new TextEncoder().encode(String(text));
}

function quotedPrintableBytes(value) {
  const source = String(value || "").replace(/=\r?\n/g, "");
  const bytes = [];
  for (let index = 0; index < source.length; index += 1) {
    const hex = source.slice(index + 1, index + 3);
    if (source[index] === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      index += 2;
    } else {
      for (const byte of bytesFromText(source[index])) bytes.push(byte);
    }
  }
  return Uint8Array.from(bytes);
}

/** Raw body bytes after the transfer encoding, before charset decoding. */
function transferBytes(body, encoding) {
  const value = String(encoding || "").toLowerCase().trim();
  if (value === "base64") {
    const clean = String(body || "").replace(/[^A-Za-z0-9+/=]/g, "");
    try { return bytesFromBinary(atob(clean)); } catch { return new Uint8Array(); }
  }
  if (value === "quoted-printable") return quotedPrintableBytes(body);
  return bytesFromText(body);
}

/** RFC 2047 encoded words: =?UTF-8?B?...?= and =?UTF-8?Q?...?= */
function decodeBytesWithCharset(bytes, charset) {
  const label = String(charset || "utf-8").toLowerCase();
  if (/utf-?8/.test(label)) return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  let out = "";
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

function qEncodedToBytes(payload) {
  const source = String(payload || "").replace(/_/g, " ");
  const bytes = [];
  for (let index = 0; index < source.length; index += 1) {
    const hex = source.slice(index + 1, index + 3);
    if (source[index] === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(source.charCodeAt(index) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

export function decodeEncodedWords(value) {
  return String(value || "")
    // RFC 2047 §6.2: whitespace between adjacent encoded words is not content.
    .replace(/(\?=)[ \t\r\n]+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (match, charset, encoding, payload) => {
      try {
        if (String(encoding).toUpperCase() === "B") {
          return decodeBytesWithCharset(bytesFromBinary(atob(payload)), charset);
        }
        return decodeBytesWithCharset(qEncodedToBytes(payload), charset);
      } catch { return match; }
    });
}

export function parseHeaderBlock(block) {
  const headers = {};
  const unfolded = String(block || "").replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (!(key in headers)) headers[key] = value;
  }
  return headers;
}

function splitMessage(raw) {
  const text = String(raw || "");
  const match = text.match(/\r?\n\r?\n/);
  if (!match) return { headers: parseHeaderBlock(text), body: "" };
  return {
    headers: parseHeaderBlock(text.slice(0, match.index)),
    body: text.slice(match.index + match[0].length),
  };
}

function contentTypeOf(headers) {
  const raw = headers["content-type"] || "text/plain; charset=utf-8";
  const pieces = raw.split(";").map((piece) => piece.trim());
  const type = (pieces.shift() || "text/plain").toLowerCase();
  const params = {};
  for (const piece of pieces) {
    const at = piece.indexOf("=");
    if (at <= 0) continue;
    params[piece.slice(0, at).trim().toLowerCase()] = piece.slice(at + 1).trim().replace(/^"|"$/g, "");
  }
  return { type, params };
}

function splitMultipart(body, boundary) {
  const marker = String(boundary).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Boundaries are only valid at the start of a line (RFC 2046 §5.1.1).
  const segments = `\r\n${String(body || "")}`.split(new RegExp(`\\r?\\n--${marker}`));
  const parts = [];
  for (let index = 1; index < segments.length; index += 1) {
    const segment = segments[index];
    const newlineAt = segment.indexOf("\n");
    const restOfLine = (newlineAt >= 0 ? segment.slice(0, newlineAt) : segment).trim();
    if (restOfLine.startsWith("--")) break; // closing delimiter
    parts.push((newlineAt >= 0 ? segment.slice(newlineAt + 1) : "").replace(/\r?\n$/, ""));
  }
  return parts;
}

function collectLeafParts(headers, body, out, depth = 0) {
  // Cap recursion: real mail nests 2-3 levels; deeper is treated as hostile.
  if (depth > 5) return out;
  const contentType = contentTypeOf(headers);
  if (contentType.type.startsWith("multipart/") && contentType.params.boundary) {
    for (const part of splitMultipart(body, contentType.params.boundary)) {
      const split = splitMessage(part);
      collectLeafParts(split.headers, split.body, out, depth + 1);
    }
    return out;
  }
  const disposition = String(headers["content-disposition"] || "").toLowerCase();
  if (disposition.startsWith("attachment")) return out;
  // Honour the part charset (RFC 2045 §5.2); unknown labels fall back to utf-8.
  const decoded = decodeBytesWithCharset(
    transferBytes(body, headers["content-transfer-encoding"]),
    contentType.params.charset || "utf-8",
  ).trim();
  if (!decoded) return out;
  if (contentType.type === "text/plain") out.push({ type: "text/plain", text: decoded });
  else if (contentType.type === "text/html") out.push({ type: "text/html", html: decoded });
  return out;
}

export function htmlToText(html) {
  return String(html || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const QUOTE_CUT_RE = /^(on .{3,500}wrote:|-{2,}\s*original message\s*-{2,}|from:\s.+|sent from my .+)$/i;

/** Drop quoted history so the agent reads only the new message (signatures stay). */
export function stripQuotedReply(text) {
  const lines = String(text || "").split(/\r?\n/);
  const kept = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (QUOTE_CUT_RE.test(line.trim()) && kept.filter((item) => item.trim()).length > 0) break;
    kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Parse a raw RFC 822 message. Prefers text/plain, falls back to HTML text.
 * autoSubmitted covers bounces and vacation replies so the agent never
 * answers an autoresponder (mail-loop protection).
 */
export function parseInboundEmail(raw) {
  const { headers, body } = splitMessage(raw);
  const leaves = collectLeafParts(headers, body, []);
  const plain = leaves.find((part) => part.type === "text/plain")?.text || "";
  const html = leaves.find((part) => part.type === "text/html")?.html || "";
  const text = (plain || htmlToText(html)).trim();
  const autoSubmittedHeader = String(headers["auto-submitted"] || "").toLowerCase();
  const precedence = String(headers.precedence || "").toLowerCase();
  return {
    from: normalizeEmailAddress(decodeEncodedWords(headers.from || "")),
    to: normalizeEmailAddress(decodeEncodedWords(headers.to || headers["delivered-to"] || "")),
    replyTo: normalizeEmailAddress(decodeEncodedWords(headers["reply-to"] || "")),
    subject: decodeEncodedWords(headers.subject || "").slice(0, 300),
    messageId: String(headers["message-id"] || "").slice(0, 300),
    inReplyTo: String(headers["in-reply-to"] || "").slice(0, 300),
    text,
    html,
    autoSubmitted: (autoSubmittedHeader && autoSubmittedHeader !== "no")
      || ["bulk", "auto_reply", "junk"].includes(precedence)
      || /^(no-?reply|do-?not-?reply|mailer-daemon)@/i.test(normalizeEmailAddress(headers.from || "")),
  };
}

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

function interpolate(template, data) {
  return String(template || "").replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = data[key];
    return value == null ? "" : String(value);
  });
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textToHtml(text) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

export const EMAIL_TEMPLATES = Object.freeze([
  "new_lead", "booking_confirmation", "call_summary", "follow_up",
  "emergency_handoff", "inbound_reply", "opt_out_confirmation",
]);

/**
 * Render template + data into { subject, text, html }.
 * `specialty` may carry per-field templates: specialty.emailTemplates[template]
 * = { subject, body }. Placeholders use {{name}} syntax.
 */
export function renderEmail({ template = "new_lead", data = {}, vertical = {}, specialty = null, businessName = null } = {}) {
  const business = businessName || data.business || vertical.businessName || "the front desk";
  const scope = { business, ...data };
  const custom = specialty?.emailTemplates?.[template]
    || specialty?.channels?.email?.templates?.[template]
    || null;

  const defaults = {
    new_lead: {
      subject: `${business}: we received your request`,
      body: "Hi {{name}},\n\nThanks for reaching out to {{business}}. We saved your details and the team will confirm the next step shortly.\n\nIf this is urgent, reply to this email or call the office during business hours.\n\n{{compliance}}",
    },
    booking_confirmation: {
      subject: `${business}: your appointment is held`,
      body: "Hi {{name}},\n\nYour {{service}} appointment is held for {{when}}.\n\nReply CONFIRM to keep it or with another time that works better.\n\n{{compliance}}",
    },
    call_summary: {
      subject: `${business}: call summary`,
      body: "Call summary\n\nCaller: {{caller}}\nReason: {{reason}}\nOutcome: {{outcome}}\n\nAction items:\n{{actionItems}}",
    },
    follow_up: {
      subject: `${business}: following up`,
      body: "Hi {{name}},\n\nJust following up on your recent contact with {{business}}. Reply to this email with a good time and we will take it from there.\n\n{{compliance}}",
    },
    emergency_handoff: {
      subject: `${business}: urgent request received`,
      body: "Hi {{name}},\n\nWe received your message and marked it urgent. The on-call team has been paged.\n\nIf this is life-threatening, call emergency services now.\n\n{{business}}",
    },
    inbound_reply: {
      subject: `Re: {{subject}}`,
      body: "{{replyText}}\n\n--\n{{business}} front desk\nThis reply was written by an A.I. assistant. Reply to this email to reach a person.",
    },
    opt_out_confirmation: {
      subject: `${business}: you are unsubscribed`,
      body: "You have been unsubscribed from automated emails from {{business}}. You will not receive further automated messages at this address. If this was a mistake, contact the office directly.",
    },
  };

  const chosen = custom || defaults[template] || defaults.new_lead;
  const subject = interpolate(chosen.subject ?? defaults[template]?.subject ?? "", scope).replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  const body = interpolate(chosen.body ?? chosen.text ?? "", scope).replace(/\n{3,}/g, "\n\n").trim();
  // Every non-reply message carries a clear opt-out notice (CAN-SPAM §5(a)(3)).
  const optOutLine = ["inbound_reply", "opt_out_confirmation", "call_summary", "emergency_handoff"].includes(template)
    ? ""
    : `Reply UNSUBSCRIBE to stop automated emails from ${business}.`;
  const text = [body, optOutLine].filter(Boolean).join("\n\n");
  const html = textToHtml(text);
  return { template, subject, text, html };
}

/* ------------------------------------------------------------------ */
/* Outbound delivery                                                   */
/* ------------------------------------------------------------------ */

function encodeWord(value) {
  const words = [];
  let chunk = [];
  const flush = () => {
    if (!chunk.length) return;
    let binary = "";
    for (const byte of chunk) binary += String.fromCharCode(byte);
    words.push(`=?UTF-8?B?${btoa(binary)}?=`);
    chunk = [];
  };
  for (const character of Array.from(String(value || "").replace(/[\r\n]+/g, " ").trim())) {
    const charBytes = [...bytesFromText(character)];
    // 45 bytes -> 60 base64 chars, staying under 75 (RFC 2047 §2) without
    // splitting a multi-byte character across words.
    if (chunk.length + charBytes.length > 45) flush();
    chunk.push(...charBytes);
  }
  flush();
  return words.join("\r\n ");
}

export function encodeHeaderValue(value) {
  const clean = String(value || "").replace(/[\r\n]+/g, " ").trim();
  if (!/[^\x20-\x7e]/.test(clean)) return clean;
  return encodeWord(clean);
}

/** Encode only the display-name phrase; the addr-spec stays ASCII (RFC 2047 §5). */
export function formatAddressHeader(value) {
  const raw = String(value || "").replace(/[\r\n]+/g, " ").trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (!match) return raw;
  const name = match[1].trim().replace(/^"|"$/g, "");
  const address = match[2].trim();
  if (!name) return address;
  if (/[^\x20-\x7e]/.test(name)) return `${encodeWord(name)} <${address}>`;
  return `"${name.replace(/"/g, "")}" <${address}>`;
}

/** Minimal RFC 5322 message used by the Cloudflare send_email binding. */
export function buildMimeMessage({ from, to, subject, text, html = "", headers = {} }) {
  const domain = normalizeEmailAddress(from).split("@")[1] || "localhost";
  const crlf = (value) => String(value || "").replace(/\r?\n/g, "\r\n");
  const lines = [
    `From: ${formatAddressHeader(from)}`,
    `To: ${formatAddressHeader(to)}`,
    `Subject: ${encodeHeaderValue(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${globalThis.crypto?.randomUUID?.() || `${Date.now()}`}@${domain}>`,
    "MIME-Version: 1.0",
  ];
  for (const [key, value] of Object.entries(headers || {})) {
    if (!value) continue;
    const safeKey = String(key).replace(/[^A-Za-z0-9-]/g, "");
    if (safeKey) lines.push(`${safeKey}: ${encodeHeaderValue(value)}`);
  }
  if (html) {
    const boundary = `alt-${Date.now().toString(36)}`;
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
      `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "", crlf(text),
      `--${boundary}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: 8bit", "", crlf(html),
      `--${boundary}--`, "",
    );
  } else {
    lines.push("Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "", crlf(text), "");
  }
  return lines.join("\r\n");
}

export function emailProvider(env = {}) {
  const explicit = String(env?.EMAIL_PROVIDER || "").toLowerCase().trim();
  if (explicit) return explicit;
  if (env?.EMAIL) return "cloudflare";
  if (env?.RESEND_API_KEY) return "resend";
  if (env?.SENDGRID_API_KEY) return "sendgrid";
  if (env?.MAILGUN_API_KEY && env?.MAILGUN_DOMAIN) return "mailgun";
  if (env?.EMAIL_WEBHOOK_URL) return "webhook";
  return "dry-run";
}

export function emailProviderStatus(env = {}) {
  const provider = emailProvider(env);
  return {
    provider,
    mode: provider === "dry-run" ? "dry-run" : "configured",
    fromAddress: normalizeEmailAddress(env?.EMAIL_FROM || "") || null,
  };
}

/** Stable dedupe key: provider id when present, else sender + subject + body hash. */
export function emailDedupeKey({ from = "", subject = "", text = "", messageId = "" } = {}) {
  const id = String(messageId || "").trim().toLowerCase();
  if (id) return id;
  let hash = 5381;
  const body = `${subject}\u0000${text}`;
  for (let index = 0; index < body.length; index += 1) hash = ((hash * 33) ^ body.charCodeAt(index)) >>> 0;
  return `${from}:${hash.toString(36)}`;
}

const PROVIDER_CREDENTIALS = Object.freeze({
  cloudflare: ["EMAIL"],
  resend: ["RESEND_API_KEY"],
  sendgrid: ["SENDGRID_API_KEY"],
  mailgun: ["MAILGUN_API_KEY", "MAILGUN_DOMAIN"],
  webhook: ["EMAIL_WEBHOOK_URL"],
});

/**
 * Send one rendered email. Always resolves:
 * { ok, mode: "dry-run"|"live"|"error", provider, to, status?, reason? }
 */
export async function deliverEmail(env = {}, message = {}) {
  const to = normalizeEmailAddress(message.to);
  if (!to) return { ok: false, mode: "error", reason: "missing_recipient" };
  const provider = emailProvider(env);
  const from = normalizeEmailAddress(message.from || env?.EMAIL_FROM || "");
  const subject = String(message.subject || "").slice(0, 200);
  let text = String(message.text || "");
  let html = String(message.html || "");
  if (env?.EMAIL_FOOTER) {
    // Operator-controlled sender identification (postal address, legal name).
    text = `${text}\n\n${env.EMAIL_FOOTER}`.trim();
    html = html ? `${html}\n${textToHtml(env.EMAIL_FOOTER)}` : html;
  }
  const replyTo = normalizeEmailAddress(message.replyTo || env?.EMAIL_REPLY_TO || "");
  const headers = message.headers || {};

  if (provider === "dry-run") return { ok: true, mode: "dry-run", provider, to, subject };

  const missing = (PROVIDER_CREDENTIALS[provider] || []).filter((name) => !env?.[name]);
  if (missing.length) {
    return { ok: false, mode: "error", provider, reason: `provider_not_configured:${missing.join(",")}` };
  }
  if (!from) return { ok: false, mode: "error", provider, reason: "email_from_required" };

  if (provider === "cloudflare") {
    try {
      const { EmailMessage } = await import("cloudflare:email");
      const mime = buildMimeMessage({
        from, to, subject, text, html,
        headers: { ...headers, ...(replyTo ? { "Reply-To": replyTo } : {}) },
      });
      await env.EMAIL.send(new EmailMessage(from, to, mime));
      return { ok: true, mode: "live", provider, to };
    } catch (error) {
      return { ok: false, mode: "error", provider, reason: String(error?.message || error) };
    }
  }

  if (provider === "resend") {
    const customHeaders = Object.fromEntries(Object.entries(headers).filter(([, value]) => value));
    return postEmailJson("https://api.resend.com/emails", { authorization: `Bearer ${env.RESEND_API_KEY}` }, {
      from: from || env.EMAIL_FROM, to: [to], subject, text, html: html || undefined,
      reply_to: replyTo || undefined,
      ...(Object.keys(customHeaders).length ? { headers: customHeaders } : {}),
    }, provider);
  }

  if (provider === "sendgrid") {
    const customHeaders = Object.fromEntries(Object.entries(headers).filter(([, value]) => value));
    return postEmailJson("https://api.sendgrid.com/v3/mail/send", { authorization: `Bearer ${env.SENDGRID_API_KEY}` }, {
      personalizations: [{ to: [{ email: to }] }],
      from: { email: from || env.EMAIL_FROM },
      reply_to: replyTo ? { email: replyTo } : undefined,
      subject,
      ...(Object.keys(customHeaders).length ? { headers: customHeaders } : {}),
      content: [
        { type: "text/plain", value: text || " " },
        ...(html ? [{ type: "text/html", value: html }] : []),
      ],
    }, provider);
  }

  if (provider === "mailgun") {
    const form = new URLSearchParams({ from: from || env.EMAIL_FROM || "", to, subject, text });
    if (html) form.set("html", html);
    if (replyTo) form.set("h:Reply-To", replyTo);
    for (const [key, value] of Object.entries(headers)) {
      if (value) form.set(`h:${key}`, String(value));
    }
    const authorization = `Basic ${btoa(`api:${env.MAILGUN_API_KEY}`)}`;
    try {
      const response = await fetch(`https://api.mailgun.net/v3/${env.MAILGUN_DOMAIN}/messages`, {
        method: "POST",
        headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
        body: form,
      });
      return { ok: response.ok, mode: "live", provider, to, status: response.status };
    } catch (error) {
      return { ok: false, mode: "error", provider, reason: String(error?.message || error) };
    }
  }

  if (provider === "webhook") {
    const target = safeWebhookUrl(env.EMAIL_WEBHOOK_URL);
    if (!target) return { ok: false, mode: "error", provider, reason: "unsafe_webhook_url" };
    try {
      const response = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json", ...(env.EMAIL_WEBHOOK_TOKEN ? { "x-webhook-token": env.EMAIL_WEBHOOK_TOKEN } : {}) },
        body: JSON.stringify({ provider: "generic-email", object: "email", fields: { to, from, subject, text, html, replyTo, ...headers } }),
      });
      return { ok: response.ok, mode: "live", provider, to, status: response.status };
    } catch (error) {
      return { ok: false, mode: "error", provider, reason: String(error?.message || error) };
    }
  }

  return { ok: false, mode: "error", provider, reason: "unknown_email_provider" };
}

async function postEmailJson(url, headers, payload, provider) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
    return { ok: response.ok, mode: "live", provider, status: response.status, to: payload.to };
  } catch (error) {
    return { ok: false, mode: "error", provider, reason: String(error?.message || error) };
  }
}
