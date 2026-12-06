import { describe, expect, it } from 'vitest';
import {
  describeMessageForPrompt,
  detectMessageKind,
  extractMediaMetadata,
} from '@persona/gowa';

describe('GOWA media detection', () => {
  it('detects media kinds from webhook payload fields', () => {
    expect(detectMessageKind({ body: 'halo' })).toBe('text');
    expect(detectMessageKind({ image: { url: 'https://x/y.jpg' } })).toBe('image');
    expect(detectMessageKind({ video: { path: 'a.mp4' } })).toBe('video');
    expect(detectMessageKind({ sticker: 'a.webp' })).toBe('sticker');
    expect(detectMessageKind({ audio: 'a.ogg' })).toBe('audio');
    expect(detectMessageKind({ document: { path: 'r.pdf' } })).toBe('document');
    expect(detectMessageKind({ video_note: 'a.mp4' })).toBe('video_note');
  });

  it('ignores empty-string media fields (text message)', () => {
    expect(detectMessageKind({ image: '' })).toBe('text');
  });

  it('extracts reference without downloading, plus caption and filename', () => {
    const meta = extractMediaMetadata(
      { image: { url: 'https://mmg.whatsapp.net/x.jpg', caption: 'Check this out!' } },
      'image',
    );
    expect(meta?.kind).toBe('image');
    expect(meta?.reference).toBe('https://mmg.whatsapp.net/x.jpg');
    expect(meta?.caption).toBe('Check this out!');
    expect(meta?.filename).toBe('x.jpg');

    const doc = extractMediaMetadata({ document: { path: 'statics/media/1752-report.pdf' } }, 'document');
    expect(doc?.filename).toBe('1752-report.pdf');
    expect(extractMediaMetadata({ body: 'x' }, 'text')).toBeNull();
  });

  it('uses the caption verbatim when present, placeholder otherwise', () => {
    expect(describeMessageForPrompt('image', 'Check this out!', null)).toBe('Check this out!');
    expect(describeMessageForPrompt('image', '', null)).toBe('[mengirim gambar]');
    expect(describeMessageForPrompt('sticker', '   ', null)).toBe('[mengirim stiker]');
    expect(describeMessageForPrompt('audio', '', null)).toBe('[mengirim pesan suara]');
    expect(
      describeMessageForPrompt('document', '', {
        kind: 'document',
        filename: 'report.pdf',
      }),
    ).toBe('[mengirim dokumen] report.pdf');
    expect(describeMessageForPrompt('text', '', null)).toBe('');
  });
});
