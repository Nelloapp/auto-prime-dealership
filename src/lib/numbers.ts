/**
 * Legge un numero scritto all'italiana: "99.250" → 99250, "12.500,50" → 12500.5,
 * "€ 9 900" → 9900. Restituisce null se il testo è vuoto o non è un numero.
 */
export function parseItalianNumber(input: string): number | null {
  const clean = input.replace(/[^\d.,-]/g, "");
  if (!clean) return null;
  let normalized = clean;
  if (clean.includes(",")) {
    normalized = clean.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(clean)) {
    normalized = clean.replace(/\./g, "");
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Come parseItalianNumber, ma sempre intero (per km, anno, cilindrata, CV, proprietari). */
export function parseItalianInteger(input: string): number | null {
  const value = parseItalianNumber(input);
  return value === null ? null : Math.round(value);
}
