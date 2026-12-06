import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export function PlaygroundPage() {
  const [conversationId, setConversationId] = useState('');
  const [providerSlug, setProviderSlug] = useState('openrouter');
  const [message, setMessage] = useState('');
  const [output, setOutput] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const { data: convs } = useQuery({
    queryKey: ['conversations-pg'],
    queryFn: () => apiFetch<{ conversations: Array<{ id: string; title: string | null; chatJid: string }> }>('/api/conversations'),
  });

  async function runTest() {
    if (!conversationId || !message.trim()) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/playground', {
        method: 'POST',
        body: JSON.stringify({ conversationId, simulatedMessage: message, providerSlug }),
      });
      setOutput(res);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI Playground</h1>
        <p className="text-sm text-zinc-500">Simulate replies without sending WhatsApp messages</p>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <select value={conversationId} onChange={(e) => setConversationId(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent">
            <option value="">Select contact conversation...</option>
            {(convs?.conversations ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.title ?? c.chatJid}</option>
            ))}
          </select>
          <select value={providerSlug} onChange={(e) => setProviderSlug(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent">
            <option value="openrouter">OpenRouter (DeepSeek)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai_compatible">OpenAI-Compatible</option>
          </select>
        </div>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Enter simulated incoming message..." className="w-full p-3 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
        <button onClick={runTest} disabled={loading} className="px-4 py-2 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
          {loading ? 'Generating...' : 'Run Simulation'}
        </button>
        {Boolean(output) && (
          <pre className="text-xs bg-zinc-50 dark:bg-zinc-950 p-3 rounded-lg overflow-auto max-h-80">
            {JSON.stringify(output, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
