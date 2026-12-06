/**
 * Build a lookup for status authors under both their phone JID and mapped LID.
 * Keep this separate from senderJid: status replies must use the original JID.
 */
export interface StoredStatusContact {
  jid: string;
  lid: string | null;
  displayName: string | null;
  pushName: string | null;
}

export function buildStatusContactNameMap(contacts: StoredStatusContact[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const contact of contacts) {
    const name = meaningfulContactName(contact.displayName, contact.jid) ??
      meaningfulContactName(contact.pushName, contact.jid);
    if (!name) continue;
    for (const jid of [contact.jid, contact.lid ?? undefined]) {
      const key = normalizeContactJid(jid);
      if (key && !names.has(key)) names.set(key, name);
    }
  }
  return names;
}

export function resolveStatusSenderName(
  senderJid: string,
  historyName: string | null | undefined,
  names: ReadonlyMap<string, string>,
): string | null {
  const contactName = names.get(normalizeContactJid(senderJid));
  if (contactName) return contactName;

  const label = historyName?.trim();
  if (label && !looksLikeJid(label)) return label;

  const localPart = senderJid.trim().split('@', 1)[0]!.replace(/:\d+$/, '');
  return localPart || label || null;
}

function normalizeContactJid(value: string | undefined): string {
  if (!value) return '';
  return value.trim().toLowerCase();
}

function looksLikeJid(value: string): boolean {
  return value.includes('@') || /^\d+$/.test(value);
}

function meaningfulContactName(value: string | null, jid: string): string | undefined {
  const name = value?.trim();
  if (!name || looksLikeJid(name)) return undefined;
  const localPart = normalizeContactJid(jid).split('@', 1)[0]?.replace(/:\d+$/, '');
  return name === localPart ? undefined : name;
}