/**
 * Règles de mot de passe de Supabase (GoTrue) : vérifiées ici AVANT l'envoi pour donner une raison précise.
 * Un « symbole » n'est valable que s'il est dans cette liste : é, à, €, §, £, µ… ne comptent pas.
 * Longueur maximale : 72 caractères (limite de bcrypt).
 */
export const SYMBOLS = '!@#$%^&*()_+-=[]{};\':"\\|<>?,./`~';
export const MAX_LENGTH = 72;

export const passwordHint = (min = 10) => `${min} à ${MAX_LENGTH} caractères, avec au moins une minuscule, une majuscule, un chiffre et un symbole parmi ${SYMBOLS.split('').join(' ')} (les accents, € et § ne comptent pas comme symboles).`;

/** Renvoie '' si le mot de passe respecte les règles, sinon un message précis en français. */
export function checkPassword(pw, { min = 8 } = {}) {
  const s = String(pw ?? '');
  if (s.length < min) return `Mot de passe trop court : ${min} caractères minimum.`;
  if (new TextEncoder().encode(s).length > MAX_LENGTH) return `Mot de passe trop long : ${MAX_LENGTH} caractères maximum.`;
  const missing = [];
  if (!/[a-z]/.test(s)) missing.push('une minuscule (a-z, sans accent)');
  if (!/[A-Z]/.test(s)) missing.push('une majuscule (A-Z, sans accent)');
  if (!/[0-9]/.test(s)) missing.push('un chiffre');
  if (![...s].some((c) => SYMBOLS.includes(c))) missing.push(`un symbole parmi ${SYMBOLS.split('').join(' ')}`);
  return missing.length ? `Il manque : ${missing.join(', ')}.` : '';
}
