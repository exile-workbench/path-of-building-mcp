// isPlainEmail (S3 R3): the one rule of a trade contact, read by the daemon's transport, the settings route, the launcher's first start and the Configure page (S38 R15, R16).
const CONTACT_MIN = 3;
const CONTACT_MAX = 254;
const PRINTABLE_MIN = 0x21;
const PRINTABLE_MAX = 0x7e;
const CONTACT_FORBIDDEN = `"'()\\`;

/** R3: 3-254 printable ASCII characters, none of `"'()\`, exactly one `@`, not first or last. */
export const isPlainEmail = (contact: string): boolean => {
  if (contact.length < CONTACT_MIN || contact.length > CONTACT_MAX) {
    return false;
  }
  for (const ch of contact) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < PRINTABLE_MIN || code > PRINTABLE_MAX || CONTACT_FORBIDDEN.includes(ch)) {
      return false;
    }
  }
  const at = contact.indexOf('@');
  return at > 0 && at === contact.lastIndexOf('@') && at < contact.length - 1;
};
