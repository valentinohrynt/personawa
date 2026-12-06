export type InlineMediaKind = 'image' | 'video' | 'file' | 'audio';

const AUDIO_MIME_TYPES = new Set([
  'audio/aac', 'audio/amr', 'audio/flac', 'audio/m4a', 'audio/m4r', 'audio/mp3',
  'audio/mpeg', 'audio/ogg', 'audio/wma', 'audio/x-ms-wma', 'audio/wav',
  'audio/vnd.wav', 'audio/vnd.wave', 'audio/wave', 'audio/x-pn-wav', 'audio/x-wav',
]);

/** Match inline uploads to the MIME types accepted by the pinned GOWA REST endpoints. */
export function isAllowedInlineMime(kind: InlineMediaKind, mimeType: string): boolean {
  const normalized = mimeType.split(';', 1)[0]!.trim().toLowerCase();
  if (kind === 'image') return ['image/jpeg', 'image/jpg', 'image/png'].includes(normalized);
  if (kind === 'video') return ['video/mp4', 'video/x-matroska', 'video/avi', 'video/x-msvideo'].includes(normalized);
  if (kind === 'audio') return AUDIO_MIME_TYPES.has(normalized);
  return normalized === 'application/octet-stream' || /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(normalized);
}