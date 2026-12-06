import { describe, expect, it } from 'vitest';
import { encodePcm16Wav } from '../../apps/web/src/lib/audio-wav.js';
import { isAllowedInlineMime } from '../../apps/api/src/services/media-policy.js';

describe('voice note WAV encoding', () => {
  it('writes the PCM WAV container with mono 16 kHz, 16-bit samples', () => {
    const samples = new Float32Array([-1, 0, 1]);
    const buffer = encodePcm16Wav(samples, 16_000);
    const view = new DataView(buffer);

    expect(String.fromCharCode(...new Uint8Array(buffer.slice(0, 4)))).toBe('RIFF');
    expect(String.fromCharCode(...new Uint8Array(buffer.slice(8, 12)))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getInt16(44, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(32767);
  });

  it('keeps the client WAV MIME type allowed by the pinned GOWA audio validator', () => {
    expect(isAllowedInlineMime('audio', 'audio/wav')).toBe(true);
    expect(isAllowedInlineMime('audio', 'audio/webm;codecs=opus')).toBe(false);
    expect(isAllowedInlineMime('image', 'image/png')).toBe(true);
    expect(isAllowedInlineMime('image', 'image/svg+xml')).toBe(false);
  });

  it('writes the exact data size and clamps samples outside the PCM range', () => {
    const buffer = encodePcm16Wav(new Float32Array([-2, 2]), 8_000);
    const view = new DataView(buffer);

    expect(buffer.byteLength).toBe(48);
    expect(view.getUint32(4, true)).toBe(40);
    expect(view.getUint32(40, true)).toBe(4);
    expect(view.getInt16(44, true)).toBe(-32768);
    expect(view.getInt16(46, true)).toBe(32767);
  });

  it('keeps a three-minute mono voice note below the inline upload cap at 8 kHz', () => {
    const threeMinutesOfSamples = new Float32Array(180 * 8_000);
    const wav = encodePcm16Wav(threeMinutesOfSamples, 8_000);

    expect(wav.byteLength).toBeLessThan(6 * 1024 * 1024);
  });
});