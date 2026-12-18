/**
 * validators.ts — Shared validation & normalization helpers for Member KYC,
 * NID/Birth ID, Bangladesh mobile numbers, and age eligibility.
 */

/** Normalize a phone string by trimming spaces/dashes and converting +880/880 prefix to 01... */
export function normalizeMobile(raw: string): string {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '').trim();
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) {
    return '0' + cleaned.slice(4);
  }
  if (/^8801[3-9]\d{8}$/.test(cleaned)) {
    return '0' + cleaned.slice(3);
  }
  return cleaned;
}

/** Validate Bangladesh mobile number (11 digits: 013–019 + 8 digits). */
export function isValidMobile(raw: string): boolean {
  const normalized = normalizeMobile(raw);
  return /^01[3-9]\d{8}$/.test(normalized);
}

/** Normalize NID or Birth Registration ID (remove spaces/hyphens). */
export function normalizeIdentityId(raw: string): string {
  return String(raw || '').replace(/[\s\-]/g, '').trim();
}

/** Validate NID (10, 13, or 17 digits) or Birth Registration ID (17 digits). */
export function isValidNidOrBirthId(raw: string): boolean {
  const normalized = normalizeIdentityId(raw);
  return /^(?:\d{10}|\d{13}|\d{17})$/.test(normalized);
}

/** Calculate exact age in full years on a reference date (defaults to today). */
export function calculateAgeYears(dob: string | Date, refDate = new Date()): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;

  let age = refDate.getFullYear() - birth.getFullYear();
  const monthDiff = refDate.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

/** Validate email format when an email is provided. */
export function isValidEmail(email: string): boolean {
  if (!email || !email.trim()) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
