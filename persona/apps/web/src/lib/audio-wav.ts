const MAX_VOICE_NOTE_SECONDS = 180;
const MAX_VOICE_NOTE_BYTES = 6 * 1024 * 1024;

/** Convert a browser-recorded blob into mono 16 kHz PCM WAV accepted by GOWA's PTT transcoder. */
export async function recordedAudioToWav(blob: Blob): Promise<File> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (decoded.duration > MAX_VOICE_NOTE_SECONDS) {
      throw new Error('Voice note maksimal 3 menit.');
    }
    // 8 kHz mono keeps a three-minute voice note comfortably below the 6 MiB
    // inline-upload cap while ffmpeg converts it to WhatsApp's Opus PTT format.
    const targetRate = 8_000;
    const frameCount = Math.ceil(decoded.duration * targetRate);
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const wav = encodePcm16Wav(rendered.getChannelData(0), targetRate);
    if (wav.byteLength > MAX_VOICE_NOTE_BYTES) {
      throw new Error('Voice note terlalu besar. Maksimal ukuran 6 MB.');
    }
    return new File([wav], `voice-note-${Date.now()}.wav`, { type: 'audio/wav' });
  } finally {
    await context.close().catch(() => {});
  }
}

export function encodePcm16Wav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * bytesPerSample, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return buffer;
}