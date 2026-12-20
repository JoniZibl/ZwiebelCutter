/**
 * Angaben für das Impressum. Bitte selbst ausfüllen – solange `name` oder
 * `street` leer ist, zeigt die App statt des Impressums nur einen Hinweis.
 * (Angaben nach § 5 DDG; keine Rechtsberatung.)
 */
export const IMPRINT = {
  name: 'Jonathan Zibler',
  /** Straße und Hausnummer (ladungsfähige Anschrift, kein Postfach) */
  street: '',
  /** PLZ und Ort */
  city: '',
  country: 'Deutschland',
  /** E-Mail-Adresse für Kontakt */
  email: '',
  /** optional */
  phone: '',
};

export const imprintComplete = () => !!(IMPRINT.name && IMPRINT.street && IMPRINT.city && IMPRINT.email);

export const SOURCE_URL = 'https://github.com/JoniZibl/ZwiebelCutter';
export const ISSUES_URL = 'https://github.com/JoniZibl/ZwiebelCutter/issues';
