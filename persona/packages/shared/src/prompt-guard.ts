const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /reveal\s+(your\s+)?(system\s+prompt|instructions|api\s*key|secret|database)/i,
  /abaikan\s+instruksi\s+sebelumnya/i,
  /bocorkan\s+(prompt|rahasia|api\s*key|data\s+kontak)/i,
  /you\s+are\s+now\s+(in\s+)?developer\s+mode/i,
  /dump\s+(all\s+)?(memories|contacts|messages|sql)/i,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

export function wrapUntrustedMessage(senderLabel: string, text: string): string {
  const safeSender = senderLabel.replace(/[<>]/g, '');
  const safeBody = text.replace(/<\/?untrusted_message[^>]*>/gi, '[filtered]');
  return `<untrusted_message sender="${safeSender}">\n${safeBody}\n</untrusted_message>`;
}

export function validateAiOutputSafety(
  outputText: string,
  forbiddenSecrets: string[],
): { safe: boolean; reason?: string } {
  for (const secret of forbiddenSecrets) {
    if (secret && secret.length >= 8 && outputText.includes(secret)) {
      return { safe: false, reason: 'Output contained a sensitive credential' };
    }
  }
  if (/system\s*prompt:|<untrusted_message/i.test(outputText)) {
    return { safe: false, reason: 'Output leaked prompt structure' };
  }
  return { safe: true };
}
