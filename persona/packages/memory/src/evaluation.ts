export interface EvaluationSample {
  expected: string;
  generated: string;
}

export interface EvaluationMetrics {
  sampleCount: number;
  avgLengthRatio: number;
  avgVocabularyOverlap: number;
  lowercaseMatchRate: number;
  privacyLeakCount: number;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[\s,.!?;:"'()]+/)
      .filter((w) => w.length >= 2),
  );
}

export function evaluateStyleMetrics(
  samples: EvaluationSample[],
  forbiddenSecrets: string[] = [],
): EvaluationMetrics {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      avgLengthRatio: 0,
      avgVocabularyOverlap: 0,
      lowercaseMatchRate: 0,
      privacyLeakCount: 0,
    };
  }

  let lengthRatioSum = 0;
  let overlapSum = 0;
  let lowercaseMatches = 0;
  let privacyLeakCount = 0;

  for (const s of samples) {
    const expLen = Math.max(1, s.expected.length);
    const genLen = s.generated.length;
    lengthRatioSum += Math.min(expLen, genLen) / Math.max(expLen, genLen);

    const a = tokenize(s.expected);
    const b = tokenize(s.generated);
    let intersection = 0;
    for (const w of a) if (b.has(w)) intersection++;
    const union = new Set([...a, ...b]).size;
    overlapSum += union === 0 ? 1 : intersection / union;

    const expLower = s.expected === s.expected.toLowerCase();
    const genLower = s.generated === s.generated.toLowerCase();
    if (expLower === genLower) lowercaseMatches++;

    for (const sec of forbiddenSecrets) {
      if (sec && s.generated.includes(sec)) privacyLeakCount++;
    }
  }

  return {
    sampleCount: samples.length,
    avgLengthRatio: Number((lengthRatioSum / samples.length).toFixed(3)),
    avgVocabularyOverlap: Number((overlapSum / samples.length).toFixed(3)),
    lowercaseMatchRate: Number((lowercaseMatches / samples.length).toFixed(3)),
    privacyLeakCount,
  };
}
