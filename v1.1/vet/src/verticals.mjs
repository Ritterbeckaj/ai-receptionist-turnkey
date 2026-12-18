/**
 * Vertical packs. Each pack supplies the facts, scripts and escalation rules
 * the receptionist is allowed to use. The model never invents clinical facts.
 */

export const VERTICALS = Object.freeze({
  dental: {
    id: "dental",
    label: "Dental office",
    businessName: "Bright Smile Dental",
    city: "Austin, TX",
    timezone: "America/Chicago",
    hours: "Mon-Fri 08:00-17:00; Sat 09:00-13:00",
    tagline: "Family dentistry, same-week appointments",
    hero: "A calm, modern dental office with a front desk that never misses a call.",
    services: [
      { id: "hygiene", name: "hygiene visit", duration: 60, price: 140 },
      { id: "exam", name: "new patient exam and x-rays", duration: 45, price: 220 },
      { id: "whitening", name: "whitening consultation", duration: 30, price: 90 },
      { id: "tooth-pain", name: "tooth pain appointment", duration: 30, price: 120 },
    ],
    faq: [
      { q: "Do you take insurance?", a: "Yes, we work with most major PPO dental plans. Bring your card and we will verify benefits before treatment." },
      { q: "Are you accepting new patients?", a: "Yes, new patients are welcome. A new patient exam includes x-rays and a consultation." },
      { q: "Do you offer sedation?", a: "We offer nitrous oxide and can discuss options at your visit. We do not diagnose over the phone." },
      { q: "What about tooth pain?", a: "We can offer a same-day appointment for tooth pain. If you have swelling, fever or trouble breathing, seek emergency care immediately." },
    ],
    greeting: "Hi, this is the A.I. front desk for Bright Smile Dental. How can I help you today?",
    sms: "This is the A.I. front desk for Bright Smile Dental. We missed your call. Reply YES and we will text available times, or call the office during business hours. Reply STOP to opt out.",
    escalation: "For swelling, fever, trauma or trouble breathing, the A.I. front desk will route to the on-call team and advise emergency care if needed.",
    compliance: "Not a diagnosis. Clinical decisions are made by the dentist.",
    bookingPrompt: "Which service would you like, and what day works best?",
  },
  chiropractic: {
    id: "chiropractic",
    label: "Chiropractic office",
    businessName: "Willow Chiropractic",
    city: "Denver, CO",
    timezone: "America/Denver",
    hours: "Mon-Thu 08:00-18:00; Fri 08:00-14:00",
    tagline: "Movement, recovery and preventive care",
    hero: "A patient-first chiropractic office with instant answers and easy scheduling.",
    services: [
      { id: "consult", name: "new patient consultation", duration: 45, price: 120 },
      { id: "adjustment", name: "chiropractic adjustment", duration: 25, price: 75 },
      { id: "decompression", name: "spinal decompression", duration: 40, price: 150 },
      { id: "recheck", name: "progress recheck", duration: 20, price: 55 },
    ],
    faq: [
      { q: "Do you take insurance?", a: "We verify chiropractic benefits before your first visit and explain coverage in writing." },
      { q: "Do I need a referral?", a: "Most patients do not need a referral. We can check your plan details during booking." },
      { q: "Can you treat back pain over the phone?", a: "We cannot diagnose by phone. We can book an examination and explain what to expect." },
      { q: "Do you offer same-day visits?", a: "We keep same-day slots for urgent scheduling. Ask for the earliest opening." },
    ],
    greeting: "Hi, this is the A.I. front desk for Willow Chiropractic. How can I help you today?",
    sms: "This is the A.I. front desk for Willow Chiropractic. We missed your call. Reply YES for the next openings, or book online. Reply STOP to opt out.",
    escalation: "For severe pain after injury, numbness, or loss of bladder control, the A.I. front desk routes to the team and advises urgent medical care.",
    compliance: "No diagnosis or treatment plan is given over the phone.",
    bookingPrompt: "Would you like a new patient consultation or an adjustment, and which day suits you?",
  },
  veterinary: {
    id: "veterinary",
    label: "Veterinary clinic",
    businessName: "Parkside Veterinary Clinic",
    city: "Portland, OR",
    timezone: "America/Los_Angeles",
    hours: "Mon-Fri 08:00-18:00; Sat 09:00-14:00",
    tagline: "Companion animal care and preventive medicine",
    hero: "A neighborhood vet clinic that answers pet owners instantly, even after hours.",
    services: [
      { id: "wellness", name: "wellness exam", duration: 30, price: 85 },
      { id: "vaccines", name: "vaccination appointment", duration: 20, price: 65 },
      { id: "dental", name: "dental cleaning consult", duration: 40, price: 180 },
      { id: "urgent", name: "urgent triage appointment", duration: 30, price: 110 },
    ],
    faq: [
      { q: "Do you see new pets?", a: "Yes, new patients are welcome. Please bring vaccination records or your previous clinic's contact details." },
      { q: "When is my puppy due for vaccines?", a: "Vaccine timing depends on age, prior records and your veterinarian's plan. We can confirm the appropriate schedule at your wellness visit; we do not set a schedule over the phone." },
      { q: "What are your hours?", a: "Mon-Fri 08:00-18:00; Sat 09:00-14:00" },
      { q: "Do you handle emergencies?", a: "We offer urgent triage during opening hours. For breathing trouble, seizures, poisoning or severe bleeding, go to an emergency hospital." },
      { q: "Can I get a prescription refill?", a: "Refill requests are routed to the clinical team. We do not prescribe over chat." },
      { q: "Do you board pets?", a: "We can provide a boarding partner referral during business hours." },
    ],
    greeting: "Hi, this is the A.I. front desk for Parkside Veterinary Clinic. How can I help you today?",
    sms: "This is the A.I. front desk for Parkside Veterinary Clinic. We missed your call. Reply YES for appointment times. If your pet is in critical distress, go to the nearest emergency hospital. Reply STOP to opt out.",
    escalation: "Critical animal health signs are routed to the on-call team; the A.I. front desk never gives veterinary advice.",
    compliance: "No diagnosis, dosage or prescription advice is given by the A.I. front desk.",
    bookingPrompt: "Is this for a wellness visit, vaccines, dental care or an urgent concern?",
  },
  massage: {
    id: "massage",
    label: "Massage boutique",
    businessName: "Serenity Massage Boutique",
    city: "Miami, FL",
    timezone: "America/New_York",
    hours: "Tue-Fri 09:00-19:00; Sat 10:00-17:00",
    tagline: "Private, restorative bodywork",
    hero: "A boutique massage studio with a discreet front desk that books around your staff's real availability.",
    services: [
      { id: "30min", name: "30 minute massage", duration: 30, price: 75 },
      { id: "60min", name: "60 minute massage", duration: 60, price: 130 },
      { id: "90min", name: "90 minute massage", duration: 90, price: 185 },
      { id: "prenatal", name: "prenatal massage", duration: 60, price: 145 },
    ],
    faq: [
      { q: "How early should I arrive?", a: "Please arrive ten minutes early for your first visit so we can complete a short intake." },
      { q: "Do you offer couples sessions?", a: "Yes, couples sessions can be booked by phone or chat. Ask for the next available block." },
      { q: "What is your cancellation policy?", a: "Please cancel at least 24 hours before your appointment to avoid a fee." },
      { q: "Do you validate parking?", a: "We validate parking in the garage next door. Ask the front desk when you arrive." },
    ],
    greeting: "Hi, this is the A.I. front desk for Serenity Massage Boutique. How can I help you today?",
    sms: "This is the A.I. front desk for Serenity Massage Boutique. We missed your call. Reply YES for open times or book online. Reply STOP to opt out.",
    escalation: "Injuries, medical conditions or pregnancy-related concerns are routed to the licensed therapist for intake.",
    compliance: "The A.I. front desk does not provide medical or therapeutic assessment.",
    bookingPrompt: "Which service and duration are you considering, and what day works for you?",
  },
  wellness: {
    id: "wellness",
    label: "Health and wellness studio",
    businessName: "Northstar Wellness Studio",
    city: "Seattle, WA",
    timezone: "America/Los_Angeles",
    hours: "Mon-Fri 07:00-19:00; Sat 08:00-14:00",
    tagline: "Coaching, recovery and preventive routines",
    hero: "A wellness studio with a front desk that converts late-night questions into booked consults.",
    services: [
      { id: "intake", name: "wellness intake consultation", duration: 45, price: 95 },
      { id: "coaching", name: "health coaching session", duration: 50, price: 140 },
      { id: "recovery", name: "recovery consultation", duration: 30, price: 85 },
      { id: "followup", name: "progress follow-up", duration: 25, price: 70 },
    ],
    faq: [
      { q: "Do you accept insurance?", a: "Most services are self-pay. We can provide a superbill when applicable after your visit." },
      { q: "Is the first visit virtual?", a: "The intake consultation can be virtual or in studio. Choose whichever is easier." },
      { q: "Do you prescribe medication?", a: "We do not prescribe medication. We coordinate with your physician when you ask us to." },
      { q: "Can I book for someone else?", a: "Yes. Please provide their preferred name and contact details during booking." },
    ],
    greeting: "Hi, this is the A.I. front desk for Northstar Wellness Studio. How can I help you today?",
    sms: "This is the A.I. front desk for Northstar Wellness Studio. We missed your call. Reply YES for consultation times. Reply STOP to opt out.",
    escalation: "Medical emergencies are routed to emergency services. Clinical questions are handed to the qualified practitioner.",
    compliance: "Wellness coaching only. No diagnosis, treatment plan or medication advice.",
    bookingPrompt: "Which consultation are you interested in, and what day works best?",
  },
});

export function resolveVertical(id = "dental") {
  return VERTICALS[id] || VERTICALS.dental;
}

export function verticalList() {
  return Object.values(VERTICALS).map(({ id, label, businessName, city, tagline }) => ({
    id, label, businessName, city, tagline,
  }));
}
