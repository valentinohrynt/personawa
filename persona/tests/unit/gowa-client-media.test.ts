import { afterEach, describe, expect, it, vi } from 'vitest';
import { GowaClient } from '@persona/gowa';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function response(body: BodyInit | null, headers: Record<string, string>, status = 200): Response {
  return new Response(body, { status, headers });
}

describe('GOWA stored media client', () => {
  it('uploads a WAV recording as a WhatsApp PTT voice note', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(JSON.stringify({ results: { message_id: 'voice-id', status: 'sent' } }), {
      'content-type': 'application/json',
    }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    await client.sendMediaBase64('audio', '628123@s.whatsapp.net', Buffer.from('wav').toString('base64'), {
      filename: 'voice-note.wav',
      ptt: true,
      mimeType: 'audio/wav',
    });

    const request = fetchMock.mock.calls[0]?.[1];
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://gowa:3000/send/audio');
    expect(request?.body).toBeInstanceOf(FormData);
    const form = request?.body as FormData;
    expect(form.get('ptt')).toBe('true');
    expect(form.get('phone')).toBe('628123@s.whatsapp.net');
    expect((form.get('audio') as File).name).toBe('voice-note.wav');
    expect((form.get('audio') as File).type).toBe('audio/wav');
    expect((form.get('audio') as File).size).toBe(3);
  });

  it('marks an audio URL as a PTT voice note when requested', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(JSON.stringify({ results: { message_id: 'voice-url-id', status: 'sent' } }), {
      'content-type': 'application/json',
    }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    await client.sendMediaByUrl('audio', '628123@s.whatsapp.net', 'https://example.test/note.wav', { ptt: true });

    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get('audio_url')).toBe('https://example.test/note.wav');
    expect(form.get('ptt')).toBe('true');
  });

  it('reads the JSON metadata returned by the message download endpoint', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(JSON.stringify({
      status: 200,
      code: 'SUCCESS',
      message: 'Media downloaded successfully',
      results: {
        message_id: 'status-id',
        status: 'Media downloaded successfully',
        media_type: 'image',
        filename: 'image.jpg',
        file_path: 'statics/media/2026-12-05/image.jpg',
        file_size: 3,
      },
    }), { 'content-type': 'application/json' }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    const saved = await client.downloadMessageMedia('status-id', 'status@broadcast', { timeoutMs: 60_000 });

    expect(saved.file_path).toBe('statics/media/2026-12-05/image.jpg');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'http://gowa:3000/message/status-id/download?phone=status%40broadcast',
    );
  });

  it('fetches only configured-GOWA stored media paths and bounds the response size', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(new Uint8Array([1, 2, 3]), {
      'content-type': 'image/jpeg',
      'content-length': '3',
    }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    const file = await client.downloadStoredMediaPath(
      'http://gowa:3000/statics/media/status/image%20one.jpg',
      { maxBytes: 3 },
    );

    expect(file.buffer).toEqual(Buffer.from([1, 2, 3]));
    expect(file.contentType).toBe('image/jpeg');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://gowa:3000/statics/media/status/image%20one.jpg');

    await expect(client.downloadStoredMediaPath('https://attacker.example/statics/media/image.jpg'))
      .rejects.toThrow('configured GOWA host');
    await expect(client.downloadStoredMediaPath('statics/media/%2e%2e/secret'))
      .rejects.toThrow('Invalid stored media reference');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects GOWA metadata JSON where binary bytes were expected', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(JSON.stringify({
      message: 'Media download failed',
      results: { file_path: 'statics/media/missing.jpg' },
    }), { 'content-type': 'application/json' }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    await expect(client.downloadStoredMediaPath('statics/media/missing.jpg'))
      .rejects.toThrow('Media download failed');
  });

  it('enforces the byte limit even when the server omits Content-Length', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(new Uint8Array([1, 2, 3]), {
      'content-type': 'image/jpeg',
    }));
    globalThis.fetch = fetchMock;
    const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

    await expect(client.downloadStoredMediaPath('statics/media/image.jpg', { maxBytes: 2 }))
      .rejects.toThrow('allowed download size');
  });
});

it('pulls all active incoming statuses across pages and filters expired and own statuses', async () => {
  const cutoff = new Date('2026-12-05T10:00:00Z');
  const row = { sender_jid: 'contact@s.whatsapp.net', timestamp: '2026-12-06T09:00:00Z' };
  const first = Array.from({ length: 100 }, (_, index) => ({ ...row, id: `status-${index}` }));
  const result = (data: unknown[]) => response(JSON.stringify({ results: { data, pagination: { total: 103 } } }), {
    'content-type': 'application/json',
  });
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(result(first))
    .mockResolvedValueOnce(result([
      { ...row, id: 'last-contact' },
      { ...row, id: 'own', is_from_me: true },
      { ...row, id: 'expired', timestamp: '2026-12-05T09:00:00Z' },
    ]));
  globalThis.fetch = fetchMock;
  const client = new GowaClient({ baseUrl: 'http://gowa:3000', username: 'test', password: 'secret' });

  const statuses = await client.getActiveStatuses(cutoff);
  expect(statuses).toHaveLength(101);
  expect(statuses.at(-1)?.id).toBe('last-contact');
  expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/chat/status%40broadcast/messages?limit=100&offset=100');
});
