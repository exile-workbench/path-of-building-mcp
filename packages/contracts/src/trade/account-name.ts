// The one comparison of trade-site account names (S16 R57, S48 R41): the site shows a name in one spelling, a hand-written
// entry may differ in ASCII case or surrounding spaces. Overlay main and a plugin compare through it alike.

/** The name as compared: trimmed, its ASCII letters lower-cased. */
export const foldedAccount = (name: string): string =>
  name.trim().replace(/[A-Z]/gu, (letter) => letter.toLowerCase());

export const sameAccount = (a: string, b: string): boolean => foldedAccount(a) === foldedAccount(b);
