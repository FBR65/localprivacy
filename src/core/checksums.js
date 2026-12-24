/**
 * Prüfsummen-Verifikation. Der Trick der deterministischen Schicht: wo eine
 * Prüfsumme existiert, ist ein Treffer praktisch beweisbar richtig.
 */

export function normalizeIban(input) {
  return String(input).replace(/[\s-]/g, '').toUpperCase();
}

/** IBAN nach ISO 13616 / mod-97. */
export function ibanValid(input) {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let digits = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) digits += ch;
    else if (code >= 65 && code <= 90) digits += String(code - 55);
    else return false;
  }
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) {
    remainder = Number(String(remainder) + digits.slice(i, i + 7)) % 97;
  }
  return remainder === 1;
}

/** Deutsche USt-IdNr. (9 Ziffern) nach ISO 7064 MOD 11,10. */
export function deVatIdValid(input) {
  const digits = String(input).replace(/^DE\s*/i, '').replace(/[\s.]/g, '');
  if (!/^\d{9}$/.test(digits)) return false;
  let product = 10;
  for (let i = 0; i < 8; i++) {
    let sum = (Number(digits[i]) + product) % 10;
    if (sum === 0) sum = 10;
    product = (2 * sum) % 11;
  }
  let check = 11 - product;
  if (check >= 10) check = 0;
  return check === Number(digits[8]);
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Prüft Tag/Monat/Jahr auf Plausibilität (inkl. Schaltjahr). */
export function dateValid(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return false;
  if (y < 1900 || y > 2100) return false;
  if (m < 1 || m > 12) return false;
  const max = m === 2 && !isLeapYear(y) ? 28 : DAYS_IN_MONTH[m - 1];
  return d >= 1 && d <= max;
}
