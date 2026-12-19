# Dental Emergency & New Patient Receptionist - Script Pack

Field: **dental** | Default plan: **pro** | On-call route: `dentist-on-call`

> High-value emergency triage and new-patient booking; a conservative $1,000 value tag is applied per captured new-patient booking (assumption, not measured LTV).

Generated from `src/specialty.mjs` by `tools/export-scripts.mjs`. Do not edit by hand.

## Channel scripts

### chat

- **emergency**: Type 'emergency' plus your symptoms and I will page the on-call dentist with your number.
- **new_patient**: Tell me your name, the best phone number, and whether you have dental insurance so the first visit is ready when you arrive.
- **booking**: Share the service (cleaning, exam, whitening, tooth pain) and a day that works; I hold the slot while we confirm.
- **insurance**: Bring your insurance card and photo ID; benefits are verified before treatment so there are no surprises.

### voice

- **opening**: Bright Smile Dental answers emergencies first, then new patients, then routine visits.
- **emergency**: Trouble breathing or uncontrolled bleeding means call emergency services now; swelling, fever or trauma go to the on-call dentist.
- **closing**: A one-page summary of this call goes to the office; urgent cases are paged before we hang up.

### email

- **signature**: Bright Smile Dental front desk
- **note**: Never include clinical diagnoses in email; offer an exam and route emergencies to the on-call dentist.

## Rule scripts

### `dental_emergency` (dental_emergency, priority: urgent)

- **chat**: I am treating this as a dental emergency and moving you to the priority queue. A handoff to the on-call dentist is being prepared now. If you have severe swelling or trouble breathing, call emergency services immediately. Which tooth hurts, and when did it start?
- **email**: We received your dental emergency message and paged the on-call dentist. If you have severe swelling, uncontrolled bleeding, a knocked-out tooth or trouble breathing, call emergency services now. Please reply with the tooth involved, when the pain started, and the best phone number to reach you.
- **routing**: route `dentist-on-call`, priority `urgent`, fallback `emergency-services`

### `new_patient` (new_patient, priority: high)

- **reply**: (computed at runtime)

### `insurance_faq` (insurance_faq, priority: normal)

- **reply**: (computed at runtime)

### `pain_booking` (pain_booking, priority: high)

- **reply**: (computed at runtime)

## Email templates

### new_lead

**Subject:** {{business}}: your appointment request

```text
Hi {{name}},

Thank you for contacting {{business}}. We received your request and will confirm the right appointment for you shortly.

To speed things up, reply with:
- your preferred day and time
- your dental insurance plan (if any)

If you are in pain right now, reply with EMERGENCY in the subject and we will prioritize you.

{{compliance}}
```

### booking_confirmation

**Subject:** {{business}}: your appointment is held

```text
Hi {{name}},

Your {{service}} appointment is held for {{when}}.

Reply CONFIRM to keep it, or send another day and time that works better.

Please bring a photo ID and your insurance card. For swelling, fever or trauma, call us right away; for trouble breathing, call emergency services.

{{compliance}}
```

### follow_up

**Subject:** {{business}}: how are you feeling?

```text
Hi {{name}},

Checking in after your recent visit to {{business}}. If you have new pain, swelling or questions, reply to this email and the clinical team will review it.

Ready for your next cleaning? Reply with a day that works and we will hold it.

{{compliance}}
```

### emergency_handoff

**Subject:** {{business}}: urgent request received

```text
Hi {{name}},

We received your urgent message and paged the on-call dentist. Keep your phone nearby; the team will reach out as soon as possible.

If you have severe swelling, uncontrolled bleeding, a knocked-out tooth or trouble breathing, call emergency services now.

{{business}}
```

## Safety boundary

- Urgent anatomical danger signs are routed to emergency services in the reply text; the receptionist never diagnoses or advises treatment.
- No clinical facts are invented: answers come from the approved vertical pack, the rules above, and the tenant configuration.
- Spoken and written replies keep the AI disclosure and consent language composed by the compliance layer.
