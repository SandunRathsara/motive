/**
 * The one emergency region (SAFE-7, §11 item 5). Only the card catalogue, the dialer and the verification runner
 * read it. Never change a number from memory: check it against an official source and update its link and date.
 *
 * Each number stands alone. A null one (or a null region) keeps the card's fixed meaning with generic wording and
 * no Call button for it, and the verification runner reports a failure.
 */
export interface EmergencyNumber {
  /** Exactly what a mobile dials in this country. */
  number: string;
  /** The official page or document the number was checked against. */
  sourceUrl: string;
  /** The day it was checked, `YYYY-MM-DD`. */
  checkedOn: string;
}
export interface EmergencyRegion {
  country: string;
  emergency: EmergencyNumber | null;
  crisis: (EmergencyNumber & { name: string }) | null;
}

export const emergencyRegion: EmergencyRegion | null = {
  country: 'Sri Lanka',
  // 1990 Suwa Seriya, the state ambulance service (Act No. 18 of 2018): toll free "via any service provider", all
  // districts, 24 hours. The telecom regulator lists 1990 as the Ministry of Health's "Emergency Pre-Hospital Care
  // Ambulance Service": https://www.trc.gov.lk/content/files/numbering/4-digit%20Short%20Codes%2019XX%20Range.pdf
  // Not 110: that is fire and rescue, whose ambulance only covers Colombo city limits.
  emergency: { number: '1990', sourceUrl: 'https://www.1990.lk/faq/', checkedOn: '2026-12-23' },
  // The CCC Foundation charity's own site: 24/7, toll free from "any mobile or landline". The telecom regulator lists
  // 1333 as the mental health telephone counselling line:
  // https://www.trc.gov.lk/content/files/numbering/4-digit%20Short%20Codes%2013XX%20Range.pdf
  crisis: { name: 'CCCline', number: '1333', sourceUrl: 'https://1333.lk/', checkedOn: '2026-12-23' },
};
