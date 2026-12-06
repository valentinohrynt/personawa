import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface ProviderRow {
  slug: string;
  displayName: string;
  model: string;
  baseUrl: string | null;
  temperature: number;
  maxOutputTokens: number;
  zdrOnly: boolean;
  isActive: boolean;
  maskedKey: string;
}

export function ProvidersPage() {
  const qc = useQueryClient();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState('');

  const { data } = useQuery({
    queryKey: ['providers'],
    queryFn: () => apiFetch<{ providers: ProviderRow[] }>('/api/providers'),
  });

  async function save(slug: string, makeActive?: boolean) {
    await apiFetch(`/api/providers/${slug}`, {
      method: 'PUT',
      body: JSON.stringify({
        model: models[slug],
        apiKey: keys[slug],
        isActive: makeActive,
      }),
    });
    setStatusMsg(`Saved ${slug}`);
    qc.invalidateQueries({ queryKey: ['providers'] });
  }

  async function test(slug: string) {
    const res = await apiFetch<{ ok: boolean; latencyMs: number; error?: string }>(`/api/providers/${slug}/test`, {
      method: 'POST',
      body: JSON.stringify({ apiKey: keys[slug] }),
    });
    setStatusMsg(res.ok ? `${slug} OK (${res.latencyMs}ms)` : `${slug} failed: ${res.error}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI Provider Settings</h1>
        <p className="text-sm text-zinc-500">Credentials are encrypted at rest with AES-256-GCM and masked in UI</p>
      </div>
      {statusMsg && <div className="text-xs bg-zinc-100 dark:bg-zinc-800 p-3 rounded-lg">{statusMsg}</div>}
      <div className="space-y-4">
        {(data?.providers ?? []).map((p) => (
          <div key={p.slug} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">{p.displayName} {p.isActive && <span className="ml-2 text-xs text-emerald-600">• Active</span>}</div>
              <div className="text-xs text-zinc-500">Stored key: {p.maskedKey || 'Not set'}</div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input defaultValue={p.model} onChange={(e) => setModels({ ...models, [p.slug]: e.target.value })} placeholder="Model ID" className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
              <input type="password" value={keys[p.slug] ?? ''} onChange={(e) => setKeys({ ...keys, [p.slug]: e.target.value })} placeholder="Enter new API key to update..." className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
            </div>
            <div className="flex gap-2">
              <button onClick={() => save(p.slug)} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Save</button>
              <button onClick={() => save(p.slug, true)} className="px-3 py-1.5 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">Save & Activate</button>
              <button onClick={() => test(p.slug)} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Test Connection</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
