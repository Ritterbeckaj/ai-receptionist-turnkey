# Privacy Policy - AI Receptionist for Massage Parlors

Version 1.2.0. Effective date: operator to fill in.

> Template notice: this policy describes exactly how the shipped software
> processes data. Fill in the bracketed operator fields, have counsel review it,
> and host it where you collect consent. It is not legal advice.

## 1. Who is responsible

Serenity Massage Boutique (the "practice") operates this AI front desk. The deploying
business is the data controller; the software operator runs the service.

Contact for privacy requests: [privacy contact email]

## 2. What we collect

When you call, chat or email the practice, the software processes:

- Contact details you give us: name, phone number, email address.
- Your message content: chat text, email body, SMS text, and call transcripts.
- Booking and request details: service wanted, day and time, insurance plan name
  if you mention it.
- Consent state: whether an AI disclosure was given and whether call recording
  consent was granted, denied or is pending.
- Technical records: message IDs, delivery IDs, timestamps, tenant number.

We do not collect payment cards through the AI front desk.

## 3. How it is used

- To answer your question and route urgent matters to on-call staff.
- To hold appointments and send confirmations you asked for.
- To keep a call or conversation summary for the practice team.
- To honor opt-outs and consent choices.

The AI assistant identifies itself as AI. Clinical, pricing and availability
facts come from the practice's approved configuration; a language model is only
used to phrase replies.

## 4. Where data is stored

The service runs on Cloudflare infrastructure. Conversation events, leads,
bookings, summaries, opt-out records and tenant configuration are stored in
Cloudflare D1 databases; live session state is held by Cloudflare Durable
Objects; outbound side effects pass through Cloudflare Queues. Data is kept only
as long as the practice configures; opt-out records are kept until removed by the
practice.

## 5. Who else receives data

Only providers the practice configures:

- Telephony: Twilio and/or Telnyx for calls and SMS.
- Speech and voice: Cloudflare Workers AI, Cloudflare Deepgram models and/or
  ElevenLabs for speech-to-text and text-to-speech.
- Email: Cloudflare Email Routing and/or the configured email provider
  (Resend, SendGrid or Mailgun).
- The practice's own CRM, calendar and escalation webhooks.

We do not sell personal data.

## 6. Recording and consent

Calls may be recorded only as the practice's policy and law allow. In
all-party-consent jurisdictions the software announces the recording and
withholds transcript storage until you consent. You can decline, and the call
still gets a normal answer.

## 7. Your choices and rights

- SMS: reply STOP to stop automated texts.
- Email: reply unsubscribe (or use the link your provider inserts).
- Ask the practice for access, correction or deletion: [privacy contact email].
- California and similar residents: the practice honors applicable access,
  deletion and non-discrimination rights. Data is not sold or shared for
  cross-context advertising.

## 8. Security

Secrets stay in the Worker's encrypted environment, never in tenant tables.
Webhook endpoints are HTTPS-only and signed or token-checked. Admin routes fail
closed without a token. No system is perfectly secure; report concerns to
[security contact email].

## 9. Children

The service is meant for adults. It is not directed to children under 13 and the
practice does not knowingly collect their data without a parent.

## 10. Changes

Material changes will be posted with a new effective date. Continued use after
that means acceptance.

This product is not certified as HIPAA-compliant out of the box. A medical
practice subject to HIPAA must add a business associate agreement with each
processor and configure retention accordingly before handling protected health
information.
