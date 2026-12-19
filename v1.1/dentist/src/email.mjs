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
  return EMAIL_RE.test(candidate) ? candidate.toLowerCase() : "";
}

export function isEmailOptOut(text) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  if (/^(stop|end|quit|cancel)$/.test(normalized)) return true;
  return /\b(unsubscribe|opt out|optout|remove me|no more emails?|take me off)\b/.test(normalized);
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

function decodeBytes(bytes) {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function decodeBase64(value) {
  const clean = String(value || "").replace(/[^A-Za-z0-9+/=]/g, "");
  if (!clean) return "";
  try { return decodeBytes(bytesFromBinary(atob(clean))); } catch { return ""; }
}

function decodeQuotedPrintable(value) {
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
  return decodeBytes(Uint8Array.from(bytes));
}

function decodeTransferEncoding(body, encoding) {
  const value = String(encoding || "").toLowerCase().trim();
  if (value === "base64") return decodeBase64(body);
  if (value === "quoted-printable") return decodeQuotedPrintable(body);
  return String(body || "");
}

/** RFC 2047 encoded words: =?UTF-8?B?...?= and =?UTF-8?Q?...?= */
export function decodeEncodedWords(value) {
  return String(value || "").replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (match, charset, encoding, payload) => {
    try {
      if (String(encoding).toUpperCase() === "B") {
        const text = decodeBytes(bytesFromBinary(atob(payload)));
        return charsetMatchesUtf8(charset) ? text : latin1(text);
      }
      const qp = payload.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      const text = decodeBytes(bytesFromText(qp));
      return charsetMatchesUtf8(charset) ? text : latin1(qp);
    } catch { return match; }
  });
}

function charsetMatchesUtf8(charset) {
  return /utf-?8/i.test(String(charset || ""));
}

function latin1(text) {
  return String(text || "").replace(/[\u0080-\u00ff]/g, (character) => character);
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
  const marker = `--${boundary}`;
  const segments = String(body || "").split(marker);
  const parts = [];
  for (let index = 1; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment.startsWith("--")) break;
    parts.push(segment.replace(/^\r?\n/, "").replace(/\r?\n$/, ""));
  }
  return parts;
}

function collectLeafParts(headers, body, out, depth = 0) {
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
  const decoded = decodeTransferEncoding(body, headers["content-transfer-encoding"]).trim();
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

const QUOTE_CUT_RE = /^(on .{3,200}wrote:|-{2,}\s*original message\s*-{2,}|from:\s.+|sent from my .+)$/i;

/** Drop quoted history and signature blocks so the agent reads only the new message. */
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
      || Boolean(headers["list-unsubscribe"])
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
      body: "Hi {{name}},\n\nYour {{service}} appointment is held for {{day}} at {{time}} ({{timezone}}).\n\nReply CONFIRM to keep it or with another time that works better.\n\n{{compliance}}",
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
  const text = interpolate(chosen.body ?? chosen.text ?? "", scope).replace(/\n{3,}/g, "\n\n").trim();
  const html = textToHtml(text);
  return { template, subject, text, html };
}

/* ------------------------------------------------------------------ */
/* Outbound delivery                                                   */
/* ------------------------------------------------------------------ */

export function encodeHeaderValue(value) {
  const clean = String(value || "").replace(/[\r\n]+/g, " ").trim();
  if (!/[^\x20-\x7e]/.test(clean)) return clean;
  const bytes = bytesFromText(clean);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

/** Minimal RFC 822 message used by the Cloudflare send_email binding. */
export function buildMimeMessage({ from, to, subject, text, html = "", headers = {} }) {
  const domain = normalizeEmailAddress(from).split("@")[1] || "localhost";
  const lines = [
    `From: ${encodeHeaderValue(from)}`,
    `To: ${encodeHeaderValue(to)}`,
    `Subject: ${encodeHeaderValue(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${globalThis.crypto?.randomUUID?.() || `${Date.now()}`}@${domain}>`,
    "MIME-Version: 1.0",
  ];
  for (const [key, value] of Object.entries(headers || {})) {
    if (value) lines.push(`${key}: ${encodeHeaderValue(value)}`);
  }
  if (html) {
    const boundary = `alt-${Date.now().toString(36)}`;
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
      `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "", String(text || ""),
      `--${boundary}`, "Content-Type: text/html; charset=utf-8", "", String(html),
      `--${boundary}--`,
    );
  } else {
    lines.push("Content-Type: text/plain; charset=utf-8", "", String(text || ""));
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
  const text = String(message.text || "");
  const html = String(message.html || "");
  const replyTo = normalizeEmailAddress(message.replyTo || env?.EMAIL_REPLY_TO || "");
  const headers = message.headers || {};

  if (provider === "dry-run") return { ok: true, mode: "dry-run", provider, to, subject };

  if (provider === "cloudflare") {
    if (!from) return { ok: false, mode: "error", provider, reason: "email_from_required" };
    try {
      const { EmailMessage } = await import("cloudflare:email");
      const mime = buildMimeMessage({ from, to, subject, text, html, headers });
      await env.EMAIL.send(new EmailMessage(from, to, mime));
      return { ok: true, mode: "live", provider, to };
    } catch (error) {
      return { ok: false, mode: "error", provider, reason: String(error?.message || error) };
    }
  }

  if (provider === "resend") {
    return postEmailJson("https://api.resend.com/emails", { authorization: `Bearer ${env.RESEND_API_KEY}` }, {
      from: from || env.EMAIL_FROM, to: [to], subject, text, html: html || undefined, reply_to: replyTo || undefined,
    }, provider);
  }

  if (provider === "sendgrid") {
    return postEmailJson("https://api.sendgrid.com/v3/mail/send", { authorization: `Bearer ${env.SENDGRID_API_KEY}` }, {
      personalizations: [{ to: [{ email: to }] }],
      from: { email: from || env.EMAIL_FROM },
      reply_to: replyTo ? { email: replyTo } : undefined,
      subject,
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
