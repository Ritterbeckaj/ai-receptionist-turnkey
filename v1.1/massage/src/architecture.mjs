/**
 * Universal integration architecture.
 *
 * Every provider is described by the same contract: capability, credentials,
 * inbound route and outbound job kind. The Worker converts provider payloads
 * into canonical jobs; the queue consumer converts canonical jobs into
 * provider calls. Adding a provider means adding one descriptor and one
 * adapter function — the receptionist core never changes.
 */

export const CAPABILITIES = Object.freeze([
  "chat", "sms", "voice", "booking", "crm", "email", "routing", "observability",
  "multi_tenancy", "compliance",
]);

export const ADAPTERS = Object.freeze([
  {
    id: "web_chat",
    capability: "chat",
    direction: "inbound+outbound",
    route: "/api/chat",
    credentials: [],
    jobKind: null,
    notes: "Deterministic core; optional AI Gateway phrasing.",
  },
  {
    id: "twilio_sms",
    capability: "sms",
    direction: "inbound+outbound",
    route: "/webhooks/twilio/sms",
    credentials: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"],
    jobKind: "sms",
    notes: "HMAC-SHA1 signature verification; TwiML reply.",
  },
  {
    id: "telnyx_sms",
    capability: "sms",
    direction: "inbound+outbound",
    route: "/webhooks/telnyx/sms",
    credentials: ["TELNYX_API_KEY", "TELNYX_FROM_NUMBER", "TELNYX_PUBLIC_KEY"],
    jobKind: "sms",
    notes: "Ed25519 signature verification with shared-token fallback.",
  },
  {
    id: "twilio_voice",
    capability: "voice",
    direction: "inbound+outbound",
    route: "/twilio/voice",
    credentials: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "ELEVENLABS_API_KEY"],
    jobKind: null,
    notes: "TwilioAdapter Media Streams; PCM TTS required.",
  },
  {
    id: "telnyx_voice",
    capability: "voice",
    direction: "inbound+outbound",
    route: "/api/telnyx/token",
    credentials: ["TELNYX_API_KEY", "TELNYX_CREDENTIAL_CONNECTION_ID"],
    jobKind: null,
    notes: "Server-issued WebRTC JWT; browser voice bridge.",
  },
  {
    id: "generic_crm",
    capability: "crm",
    direction: "outbound",
    route: "/webhooks/generic",
    credentials: ["CRM_WEBHOOK_URL", "WEBHOOK_TOKEN"],
    jobKind: "crm",
    notes: "Field-mapped contact payload; replace adapter for HubSpot/Salesforce/etc.",
  },
  {
    id: "email_channel",
    capability: "email",
    direction: "bidirectional",
    route: "/webhooks/email/inbound",
    credentials: ["EMAIL_FROM", "WEBHOOK_TOKEN", "RESEND_API_KEY", "SENDGRID_API_KEY", "MAILGUN_API_KEY", "EMAIL_WEBHOOK_URL", "EMAIL"],
    jobKind: "email",
    notes: "Inbound MIME or JSON webhook; outbound via Cloudflare send_email, Resend, SendGrid, Mailgun or webhook; dry-run without credentials.",
  },
  {
    id: "generic_email",
    capability: "email",
    direction: "outbound",
    route: "/webhooks/generic",
    credentials: ["EMAIL_WEBHOOK_URL", "WEBHOOK_TOKEN"],
    jobKind: "email",
    notes: "Legacy lead-email relay webhook, kept for deployments without a provider.",
  },
  {
    id: "generic_calendar",
    capability: "booking",
    direction: "outbound",
    route: "/webhooks/generic",
    credentials: ["CALENDAR_WEBHOOK_URL", "WEBHOOK_TOKEN"],
    jobKind: "calendar",
    notes: "Booking hold payload; map to Google Calendar, Calendly or practice PM.",
  },
  {
    id: "d1_events",
    capability: "observability",
    direction: "outbound",
    route: "/api/events",
    credentials: ["DB"],
    jobKind: "event",
    notes: "D1 in production, in-memory fallback locally.",
  },
  {
    id: "cloudflare_queue",
    capability: "observability",
    direction: "outbound",
    route: "queue consumer",
    credentials: ["SIDE_EFFECTS"],
    jobKind: "*",
    notes: "At-least-once side effects with ack/retry.",
  },
  {
    id: "workers_logs",
    capability: "observability",
    direction: "outbound",
    route: "console.log(JSON.stringify(...))",
    credentials: [],
    jobKind: null,
    notes: "Workers Logs + Traces enabled in wrangler.jsonc.",
  },
  {
    id: "d1_tenant_config",
    capability: "multi_tenancy",
    direction: "inbound",
    route: "/api/tenants/resolve",
    credentials: ["DB"],
    jobKind: null,
    notes: "Inbound To number resolves tenant prompts, hours, tier and calendar secret reference from D1.",
  },
  {
    id: "compliance_policy",
    capability: "compliance",
    direction: "inbound+outbound",
    route: "/api/chat, /twilio/voice, /webhooks/*",
    credentials: ["DEFAULT_STATE", "AI_DISCLOSURE_POLICY", "RECORDING_CONSENT_MODEL"],
    jobKind: null,
    notes: "AI disclosure and recording disclaimer composed per tenant jurisdiction.",
  },
]);

export function adapterContract() {
  return {
    canonicalJob: {
      kind: "sms | crm | email | calendar | event",
      payload: "JSON-serializable object",
      to: "optional E.164 phone for sms",
      body: "optional message body for sms",
    },
    inboundAdapter(request, env) {
      return { payload, response, events };
    },
    outboundAdapter(job, env) {
      return { ok, mode: "live | dry-run", status: "optional HTTP status" };
    },
  };
}

export function integrationMatrix() {
  return {
    capabilities: CAPABILITIES,
    adapters: ADAPTERS,
    contract: adapterContract(),
  };
}
