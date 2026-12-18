/**
 * Compliance and transparency helpers.
 *
 * This is a configurable policy engine, not legal advice. The operator must
 * confirm local requirements for each client. Defaults are conservative:
 * AI use is always disclosed, and an unspecified jurisdiction is treated as
 * requiring all-party recording consent.
 */

/** Common all-party recording-consent jurisdictions; override per tenant. */
export const ALL_PARTY_JURISDICTIONS = Object.freeze(new Set([
  "CA", "CT", "DE", "DC", "FL", "IL", "MD", "MA", "MT", "NV", "NH", "OR", "PA", "WA",
]));

/** Jurisdictions with specific bot/AI disclosure rules; disclosure is on by default everywhere. */
export const AI_DISCLOSURE_JURISDICTIONS = Object.freeze(new Set(["CA", "UT", "NY"]));

const CONSENT_RE = /\b(i\s+(do\s+)?(consent|agree|approve)|yes,?\s+i\s+(consent|agree)|you\s+(may|can)\s+record|recording\s+is\s+(ok|okay|fine)|continue\s+with\s+recording)\b/i;
const REFUSAL_RE = /\b(?:no,?\s+(?:do\s+not|don'?t)\s+record|do\s+not\s+record|don'?t\s+record|stop\s+recording|i\s+decline|without\s+recording|no\s+recording)\b/i;

export function normalizeJurisdiction(value) {
  const raw = String(value || "").trim().toUpperCase();
  const stateNames = {
    CALIFORNIA: "CA", CONNECTICUT: "CT", DELAWARE: "DE", FLORIDA: "FL", ILLINOIS: "IL",
    MARYLAND: "MD", MASSACHUSETTS: "MA", MONTANA: "MT", NEVADA: "NV",
    "NEW HAMPSHIRE": "NH", OREGON: "OR", PENNSYLVANIA: "PA", WASHINGTON: "WA",
  };
  return stateNames[raw] || raw.slice(0, 2);
}

export function complianceForTenant(tenant = {}) {
  const jurisdiction = normalizeJurisdiction(tenant.state || tenant.jurisdiction);
  const configuredModel = String(tenant.recordingConsentModel || tenant.recordingConsent || "").toLowerCase();
  const allParty = configuredModel === "all_party" || configuredModel === "two_party"
    ? true
    : configuredModel === "one_party"
      ? false
      : jurisdiction
        ? ALL_PARTY_JURISDICTIONS.has(jurisdiction)
        : true;

  const policy = String(tenant.aiDisclosurePolicy || tenant.ai_disclosure_policy || "always").toLowerCase();
  const aiRequired = policy === "never"
    ? false
    : policy === "required_only"
      ? AI_DISCLOSURE_JURISDICTIONS.has(jurisdiction)
      : true;

  const recordingEnabled = tenant.recordingEnabled !== false && tenant.recording_enabled !== false;
  const aiDisclosureText = tenant.aiDisclosureText || tenant.ai_disclosure_text
    || "You are speaking with an A.I. assistant, not a human. You can ask for a person at any time.";
  const recordingDisclaimer = tenant.recordingDisclaimer || tenant.recording_disclaimer
    || (allParty
      ? "This call may be recorded only with your consent. Please say 'I consent to recording' if you agree."
      : "This call may be recorded for quality and training.");

  return {
    jurisdiction: jurisdiction || "UNSPECIFIED",
    aiDisclosureRequired: aiRequired,
    aiDisclosureText,
    recordingEnabled,
    recordingConsentModel: allParty ? "all_party" : "one_party",
    recordingDisclaimer,
    needsExplicitConsent: recordingEnabled && allParty,
    policySource: configuredModel || jurisdiction || "conservative-default",
  };
}

/**
 * Build a spoken/written greeting. Recording notices belong on voice calls;
 * AI identity disclosure is included for chat and voice when policy requires.
 */
export function composeGreeting(baseGreeting, compliance, channel = "voice") {
  const parts = [String(baseGreeting || "").trim()];
  if (compliance.aiDisclosureRequired) parts.push(compliance.aiDisclosureText);
  if (channel === "voice" && compliance.recordingEnabled) parts.push(compliance.recordingDisclaimer);
  return parts.filter(Boolean).join(" ");
}

export function evaluateRecordingConsent(text) {
  const value = String(text || "");
  if (CONSENT_RE.test(value)) return "granted";
  if (REFUSAL_RE.test(value)) return "denied";
  return null;
}

/**
 * Apply a caller's spoken consent decision to the voice session. Without an
 * explicit grant in all-party jurisdictions, transcript and CRM storage are
 * withheld while the call still receives a normal response.
 */
export function applyRecordingConsent(state = {}, transcript = "", compliance = {}) {
  const decision = evaluateRecordingConsent(transcript);
  const status = decision || state.recordingConsent || "pending";
  const events = [];
  if (decision && compliance.needsExplicitConsent && decision !== state.recordingConsent) {
    events.push({
      type: "recording_consent",
      channel: "voice",
      label: decision === "granted" ? "Recording consent granted" : "Recording consent denied",
      detail: decision === "granted"
        ? "Caller affirmatively consented to recording."
        : "Caller declined recording; transcript storage is withheld.",
    });
  }
  return {
    status,
    events,
    allowRecording: !(compliance.needsExplicitConsent && status !== "granted"),
  };
}

/**
 * Keep only jobs that are safe to queue when recording is not permitted.
 * Internal events and urgent escalations remain available; CRM, email, SMS
 * and calendar side effects are withheld.
 */
export function consentFilteredJobs(jobs = [], allowRecording = true) {
  const list = Array.isArray(jobs) ? jobs : [];
  if (allowRecording) return [...list];
  return list.filter((job) => {
    const kind = job && (job.kind || job.type);
    return kind === "event" || kind === "escalation";
  });
}

export function complianceEvents(compliance, consentStatus = "pending") {
  const events = [{
    type: "compliance",
    channel: "system",
    label: "Disclosure and consent policy applied",
    detail: `AI disclosure=${compliance.aiDisclosureRequired}; recording=${compliance.recordingEnabled}; consent=${compliance.recordingConsentModel}; jurisdiction=${compliance.jurisdiction}`,
  }];
  if (compliance.needsExplicitConsent) {
    events.push({
      type: "recording_consent",
      channel: "voice",
      label: consentStatus === "granted" ? "Recording consent granted" : "Recording withheld pending consent",
      detail: consentStatus === "granted" ? "Caller affirmatively consented to recording." : compliance.recordingDisclaimer,
    });
  }
  return events;
}
