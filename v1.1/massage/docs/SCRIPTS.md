# Massage After-Hours Booking Receptionist - Script Pack

Field: **massage** | Default plan: **pro** | On-call route: `massage-scheduling`

> Capture impulsive 8 PM+ and Sunday-morning bookings while no one is at the desk.

Generated from `src/specialty.mjs` by `tools/export-scripts.mjs`. Do not edit by hand.

## Channel scripts

### chat

- **red_flag**: Pregnancy concerns, injuries and medical conditions go to the licensed therapist; severe pain or trouble breathing means emergency care now.
- **impulse**: Tell me duration (30, 60 or 90 minutes) and a time tonight or this weekend, and I hold it immediately.
- **after_hours**: After-hours requests are held the moment you ask; no staffed desk is needed.
- **gift_card**: I can log gift-card interest for the front desk; card details are never sent by text or email from here.
- **pricing**: Session prices are listed per duration; the desk confirms any add-ons before you pay.

### voice

- **opening**: Serenity Massage Boutique books after hours and weekends without a staffed desk.
- **red_flag**: Pregnancy-related concerns, injuries and medical conditions go to a licensed therapist, never to a booking hold.
- **closing**: Your hold and intake notes go to the studio; the therapist reviews medical notes before the session.

### email

- **signature**: Serenity Massage Boutique front desk
- **note**: Keep email replies discreet: no medical assessment, no card details, offer a hold and therapist intake.

## Rule scripts

### `massage_red_flag` (massage_red_flag, priority: urgent)

- **chat**: I cannot assess medical symptoms here. If you have severe pain, trouble breathing or heavy bleeding, call emergency services now. I routed your note to the licensed therapist and I am not holding a session.
- **email**: We received your message and routed it to the licensed therapist for intake before any session. We cannot assess medical or pregnancy-related concerns by email. If you have severe pain, trouble breathing or heavy bleeding, call emergency services now.
- **routing**: route `massage-scheduling`, priority `urgent`, fallback `emergency-services`

### `impulse_booking` (impulse_booking, priority: high)

- **reply**: (computed at runtime)

### `after_hours_booking` (after_hours_booking, priority: high)

- **reply**: (computed at runtime)

### `massage_faq` (massage_faq, priority: normal)

- **reply**: (computed at runtime)

### `gift_card_faq` (gift_card_faq, priority: normal)

- **reply**: (computed at runtime)

### `generic_booking` (generic_booking, priority: normal)

- **reply**: (computed at runtime)

## Email templates

### new_lead

**Subject:** {{business}}: your session request

```text
Hi {{name}},

Thank you for contacting {{business}}. We received your request and will confirm your session shortly.

Reply with:
- duration (30, 60 or 90 minutes) and service
- the day and time you prefer
- any medical note the therapist should see before intake

If you are pregnant or have an injury or medical condition, the licensed therapist will review your note before the session is confirmed.

{{compliance}}
```

### booking_confirmation

**Subject:** {{business}}: your session is held

```text
Hi {{name}},

Your {{service}} is held for {{when}}.

Please arrive ten minutes early for intake. Reply CONFIRM to keep it, or ask for another time; cancellations inside 24 hours may incur a fee.

{{compliance}}
```

### follow_up

**Subject:** {{business}}: book your next session?

```text
Hi {{name}},

Thanks for visiting {{business}}. Ready for the next one? Reply with a day and we will hold it.

Evening and weekend holds are answered automatically.

{{compliance}}
```

### emergency_handoff

**Subject:** {{business}}: medical intake needed

```text
Hi {{name}},

We received your message and routed it to the licensed therapist for intake. No session is held until that review happens.

If you have severe pain, trouble breathing or heavy bleeding, call emergency services now.

{{business}}
```

## Safety boundary

- Urgent anatomical danger signs are routed to emergency services in the reply text; the receptionist never diagnoses or advises treatment.
- No clinical facts are invented: answers come from the approved vertical pack, the rules above, and the tenant configuration.
- Spoken and written replies keep the AI disclosure and consent language composed by the compliance layer.
