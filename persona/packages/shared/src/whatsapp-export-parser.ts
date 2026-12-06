export interface ParsedWhatsAppLine {
  timestamp: Date;
  senderName: string;
  body: string;
  isSystem: boolean;
  lineNumber: number;
}

// Supports:
// - 15/10/23, 10:30 - Sender: message
// - 15/10/2023 10.30 - Sender: message (Indonesian dot time)
// - [10/15/23, 10:30:00 AM] Sender: message
// - 2023-10-15, 10:30 - Sender: message
const LINE_HEADER_RE =
  /^\[?(\d{1,4}[\/.-]\d{1,2}[\/.-]\d{2,4}),?\s+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[APap][Mm])?)\]?(?:\s*-\s*|\s+)(.+)$/;

const SYSTEM_PHRASES = [
  'messages and calls are end-to-end encrypted',
  'pesan dan panggilan terenkripsi secara end-to-end',
  'created group',
  'membuat grup',
  'changed the subject',
  'mengubah subjek',
  'added ',
  'menambahkan ',
  'left',
  'keluar',
  'security code changed',
  'kode keamanan berubah',
];

function parseDateParts(dateStr: string, timeStr: string): Date {
  const cleanTime = timeStr.replace(/\./g, ':').trim();
  const sep = dateStr.includes('/') ? '/' : dateStr.includes('-') ? '-' : '.';
  const parts = dateStr.split(sep).map((n) => parseInt(n, 10));
  let year: number;
  let month: number;
  let day: number;

  if ((parts[0] ?? 0) > 1900) {
    // YYYY-MM-DD
    year = parts[0]!;
    month = (parts[1] ?? 1) - 1;
    day = parts[2] ?? 1;
  } else {
    // DD/MM/YY(YY) or MM/DD/YY(YY) -> default DD/MM (Indonesian & international), fallback if month > 12
    const p0 = parts[0] ?? 1;
    const p1 = parts[1] ?? 1;
    const p2 = parts[2] ?? 2024;
    year = p2 < 100 ? 2000 + p2 : p2;
    if (p1 > 12) {
      month = p0 - 1;
      day = p1;
    } else {
      day = p0;
      month = p1 - 1;
    }
  }

  const ampmMatch = cleanTime.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([APap][Mm])?/);
  let hour = parseInt(ampmMatch?.[1] ?? '0', 10);
  const minute = parseInt(ampmMatch?.[2] ?? '0', 10);
  const second = parseInt(ampmMatch?.[3] ?? '0', 10);
  const ampm = ampmMatch?.[4]?.toUpperCase();
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;

  return new Date(Date.UTC(year, month, day, hour - 7, minute, second)); // Asia/Jakarta UTC+7 -> UTC
}

export function parseWhatsAppExportTxt(content: string): ParsedWhatsAppLine[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const results: ParsedWhatsAppLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const trimmed = raw.replace(/^\u200e/, '').trim();
    if (!trimmed) continue;

    const match = trimmed.match(LINE_HEADER_RE);
    if (match) {
      const [, dateStr, timeStr, rest] = match as [string, string, string, string];
      const timestamp = parseDateParts(dateStr, timeStr);
      const colonIdx = rest.indexOf(': ');
      if (colonIdx > 0) {
        const senderName = rest.slice(0, colonIdx).trim();
        const body = rest.slice(colonIdx + 2);
        const lower = body.toLowerCase();
        const isSystem =
          body === '<Media omitted>' ||
          body === '<Media tidak disertakan>' ||
          SYSTEM_PHRASES.some((p) => lower.includes(p));
        results.push({ timestamp, senderName, body, isSystem, lineNumber: i + 1 });
      } else {
        results.push({
          timestamp,
          senderName: 'SYSTEM',
          body: rest,
          isSystem: true,
          lineNumber: i + 1,
        });
      }
    } else if (results.length > 0) {
      const prev = results[results.length - 1]!;
      prev.body += `\n${raw}`;
    }
  }

  return results;
}
