import { describe, expect, it } from 'vitest';
import {
  analyzeOwnerWritingStyle,
  buildTrainingExamplesFromMessages,
  evaluateStyleMetrics,
  exportDatasetFormat,
} from '@persona/memory';

describe('personality style & dataset generation', () => {
  it('analyzes Indonesian/English casual writing style', () => {
    const stats = analyzeOwnerWritingStyle([
      { text: 'blm tau sih, emg knp?' },
      { text: 'oke siap gw otw bentar ya' },
      { text: 'gak bisa bgt hari ini wkwk' },
    ]);
    expect(stats.sampleCount).toBe(3);
    expect(stats.lowercaseRatio).toBe(1);
    expect(stats.preferredLanguages).toContain('id');
    expect(stats.commonSlang).toContain('blm');
  });

  it('builds training pairs from verified owner_human replies and excludes ai_generated & unknown', () => {
    const base = new Date('2026-01-01T10:00:00Z').getTime();
    const pairs = buildTrainingExamplesFromMessages([
      { id: '1', direction: 'inbound', authorship: 'incoming_contact', text: 'halo', sentAt: new Date(base) },
      { id: '2', direction: 'outbound', authorship: 'owner_human', text: 'halo knp?', sentAt: new Date(base + 10_000) },
      { id: '3', direction: 'inbound', authorship: 'incoming_contact', text: 'jadi gak?', sentAt: new Date(base + 20_000) },
      { id: '4', direction: 'outbound', authorship: 'ai_generated', text: 'Saya adalah AI', sentAt: new Date(base + 30_000) },
      { id: '5', direction: 'inbound', authorship: 'incoming_contact', text: 'otp kamu brp?', sentAt: new Date(base + 40_000) },
      { id: '6', direction: 'outbound', authorship: 'owner_human', text: 'otp: 991823', sentAt: new Date(base + 50_000) },
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.ownerResponseText).toBe('halo knp?');
  });

  it('exports OpenAI and Gemini SFT formats and computes style metrics', () => {
    const jsonl = exportDatasetFormat(
      [{ contextTurns: [], incomingText: 'halo', ownerResponseText: 'iya knp', split: 'train' }],
      'gemini_sft',
    );
    expect(jsonl).toContain('"role":"model"');
    const metrics = evaluateStyleMetrics([{ expected: 'blm tau sih', generated: 'blm tau nih' }]);
    expect(metrics.lowercaseMatchRate).toBe(1);
    expect(metrics.privacyLeakCount).toBe(0);
  });
});
