export type MessageKind =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'video_note'
  | 'location'
  | 'contact'
  | 'poll'
  | 'unknown';

const MEDIA_FIELDS: Array<{ field: string; kind: MessageKind }> = [
  { field: 'image', kind: 'image' },
  { field: 'video', kind: 'video' },
  { field: 'audio', kind: 'audio' },
  { field: 'document', kind: 'document' },
  { field: 'sticker', kind: 'sticker' },
  { field: 'video_note', kind: 'video_note' },
  { field: 'location', kind: 'location' },
  { field: 'contact', kind: 'contact' },
  { field: 'poll', kind: 'poll' },
];

/** Detects which media field GOWA populated on a webhook message payload. */
export function detectMessageKind(payload: Record<string, unknown>): MessageKind {
  for (const { field, kind } of MEDIA_FIELDS) {
    const value = payload[field];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.length === 0) continue;
    return kind;
  }
  return 'text';
}

export interface MediaMetadata {
  kind: MessageKind;
  /** Path (auto-download enabled) or URL (disabled) reported by GOWA. Never fetched by Persona. */
  reference?: string;
  caption?: string;
  filename?: string;
  mimetype?: string;
  durationSec?: number;
  latitude?: number;
  longitude?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function pickString(obj: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

function pickNumber(obj: Record<string, unknown> | null, keys: string[]): number | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return undefined;
}

export function extractMediaMetadata(
  payload: Record<string, unknown>,
  kind: MessageKind,
): MediaMetadata | null {
  if (kind === 'text') return null;

  const entry = MEDIA_FIELDS.find((m) => m.kind === kind);
  const raw = entry ? payload[entry.field] : undefined;
  const record = asRecord(raw);

  const reference =
    typeof raw === 'string'
      ? raw
      : pickString(record, ['path', 'url', 'file', 'reference']);

  const rawFilename = reference ? reference.split(/[\\/]/).pop() : undefined;

  return {
    kind,
    reference,
    caption: pickString(record, ['caption', 'title']) ?? undefined,
    filename: pickString(record, ['filename', 'file_name', 'name']) ?? rawFilename,
    mimetype: pickString(record, ['mimetype', 'mime_type']),
    durationSec: pickNumber(record, ['duration', 'duration_sec']),
    latitude: pickNumber(record, ['latitude', 'lat']),
    longitude: pickNumber(record, ['longitude', 'lng', 'lon']),
  };
}

const PLACEHOLDERS: Record<MessageKind, string> = {
  text: '',
  image: '[mengirim gambar]',
  video: '[mengirim video]',
  audio: '[mengirim pesan suara]',
  document: '[mengirim dokumen]',
  sticker: '[mengirim stiker]',
  video_note: '[mengirim video singkat]',
  location: '[mengirim lokasi]',
  contact: '[mengirim kontak]',
  poll: '[membuat polling]',
  unknown: '[mengirim lampiran]',
};

/**
 * Text the LLM should see for this message. Captions are used verbatim; media
 * without a caption becomes a neutral placeholder so the model knows what arrived
 * without inventing content it cannot see.
 */
export function describeMessageForPrompt(
  kind: MessageKind,
  body: string,
  media: MediaMetadata | null,
): string {
  const trimmed = body.trim();
  if (trimmed) return trimmed;
  if (kind === 'text') return '';

  const base = PLACEHOLDERS[kind] ?? PLACEHOLDERS.unknown;
  if (kind === 'document' && media?.filename) return `${base} ${media.filename}`;
  return base;
}
