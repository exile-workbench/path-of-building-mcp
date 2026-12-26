// The POESESSID's form (S16 R44, review W2): 32 hexadecimal characters, as the site sets it. The one definition the
// Configure field and the daemon's session route both check; a pasted `POESESSID=` prefix is taken off first.

const PREFIX = /^POESESSID=/iu;
const FORM = /^[0-9a-f]{32}$/iu;

/** The value as typed or pasted, trimmed and without a leading `POESESSID=`. */
export const sessionIdOf = (raw: string): string => raw.trim().replace(PREFIX, '');

/** True for a value of the POESESSID's form. Never names the value. */
export const isSessionIdForm = (value: string): boolean => FORM.test(value);
