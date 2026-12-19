# Chiropractic Recurring Care Receptionist - Script Pack

Field: **chiropractic** | Default plan: **pro** | On-call route: `chiropractor-on-call`

> Routine rescheduling, recall reactivation and 24/7 new-patient intake for recurring adjustment plans.

Generated from `src/specialty.mjs` by `tools/export-scripts.mjs`. Do not edit by hand.

## Channel scripts

### chat

- **red_flag**: If you have numbness, weakness, or loss of bladder or bowel control after an injury, seek urgent medical care; I will not hold an adjustment.
- **reschedule**: Send the visit you want to move and the new day you prefer; I hold the new time for you.
- **recall**: Tell me roughly when your last adjustment was and I will place you in the recall lane for a follow-up.
- **new_patient**: I can start intake 24/7: your name, best phone number, and what you would like help with.
- **insurance**: We verify chiropractic benefits before your first visit and explain coverage in writing.

### voice

- **opening**: Willow Chiropractic moves recurring reschedules first, then recall checks, then new-patient intake.
- **red_flag**: Numbness, weakness or bladder changes after an injury go to urgent care, not an adjustment hold.
- **closing**: The office gets a summary of this call; recall follow-ups are queued for the next business day.

### email

- **signature**: Willow Chiropractic front desk
- **note**: Never suggest an adjustment in writing for red-flag symptoms; direct to urgent care and log the handoff.

## Rule scripts

### `chiro_red_flag` (chiro_red_flag, priority: urgent)

- **chat**: I cannot assess an injury here. Because of the signs you described, seek urgent medical care or call emergency services now. I noted the request for the team and I am not holding an adjustment.
- **email**: We received your message and flagged it for the clinical team. We cannot assess injuries by email, and we do not place adjustment holds for numbness, weakness or bladder changes after an injury. Please seek urgent medical care or call emergency services now.
- **routing**: route `chiropractor-on-call`, priority `urgent`, fallback `emergency-services`

### `chiro_reschedule` (chiro_reschedule, priority: high)

- **reply**: (computed at runtime)

### `recall_candidate` (recall_candidate, priority: normal)

- **reply**: (computed at runtime)

### `new_patient_intake` (new_patient_intake, priority: high)

- **reply**: (computed at runtime)

### `insurance_faq` (insurance_faq, priority: normal)

- **reply**: (computed at runtime)

### `chiro_booking` (chiro_booking, priority: normal)

- **reply**: (computed at runtime)

## Email templates

### new_lead

**Subject:** {{business}}: your intake request

```text
Hi {{name}},

Thank you for reaching out to {{business}}. We received your request and will confirm your new-patient consultation shortly.

Reply with your preferred day, best phone number and insurance plan (if any) so we can verify benefits before your visit.

If you have numbness, weakness, or loss of bladder control after an injury, please seek urgent medical care right away.

{{compliance}}
```

### booking_confirmation

**Subject:** {{business}}: your visit is held

```text
Hi {{name}},

Your {{service}} is held for {{when}}.

Reply CONFIRM to keep it, or send the day that fits your recurring plan better and we will update the series.

{{compliance}}
```

### follow_up

**Subject:** {{business}}: time for a check-in?

```text
Hi {{name}},

It has been a few weeks since your last visit to {{business}}. If you want to keep your adjustment plan on track, reply with a day that works and we will hold it.

If something new hurts after an injury, tell us in your reply; some symptoms need urgent medical care instead of an adjustment.

{{compliance}}
```

### emergency_handoff

**Subject:** {{business}}: urgent request received

```text
Hi {{name}},

We received your message and flagged it for the clinical team. We cannot assess injuries by email, and we do not place adjustment holds for red-flag symptoms.

If you have severe pain after an injury, numbness, weakness, or loss of bladder or bowel control, seek urgent medical care or call emergency services now.

{{business}}
```

## Safety boundary

- Urgent anatomical danger signs are routed to emergency services in the reply text; the receptionist never diagnoses or advises treatment.
- No clinical facts are invented: answers come from the approved vertical pack, the rules above, and the tenant configuration.
- Spoken and written replies keep the AI disclosure and consent language composed by the compliance layer.
