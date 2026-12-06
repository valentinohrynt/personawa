import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface ProfileVersion {
  id: string;
  versionNumber: number;
  styleStats: Record<string, unknown>;
  customInstructions: string;
  confidence: number;
  createdAt: string;
}

export function PersonalityPage() {
  const qc = useQueryClient();
  const [instructions, setInstructions] = useState('');

  const { data } = useQuery({
    queryKey: ['personality'],
    queryFn: () => apiFetch<{ profile: { activeVersionId: string } | null; versions: ProfileVersion[] }>('/api/personality'),
  });

  const active = data?.versions.find((v) => v.id === data.profile?.activeVersionId) ?? data?.versions[0];

  async function analyze() {
    await apiFetch('/api/personality/analyze', {
      method: 'POST',
      body: JSON.stringify({ customInstructions: instructions || active?.customInstructions }),
    });
    qc.invalidateQueries({ queryKey: ['personality'] });
  }

  async function rollback(versionId: string) {
    await apiFetch(`/api/personality/rollback/${versionId}`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['personality'] });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Personality Studio</h1>
          <p className="text-sm text-zinc-500">Statistical writing style, instructions, and version rollback</p>
        </div>
        <button onClick={analyze} className="px-4 py-2 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
          Re-analyze Style
        </button>
      </div>

      {active && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2">
            <div className="text-sm font-semibold">Active Profile v{active.versionNumber} (Confidence {active.confidence.toFixed(2)})</div>
            <pre className="text-xs bg-zinc-50 dark:bg-zinc-950 p-3 rounded-lg overflow-auto max-h-60">
              {JSON.stringify(active.styleStats, null, 2)}
            </pre>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="text-sm font-semibold">Custom Instructions</div>
            <textarea
              defaultValue={active.customInstructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={6}
              className="w-full p-2.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
        <div className="text-sm font-semibold mb-2">Version History</div>
        <div className="space-y-2 text-xs">
          {(data?.versions ?? []).map((v) => (
            <div key={v.id} className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2">
              <span>v{v.versionNumber} — {new Date(v.createdAt).toLocaleString()}</span>
              {v.id === data?.profile?.activeVersionId ? (
                <span className="text-emerald-600 font-medium">Active</span>
              ) : (
                <button onClick={() => rollback(v.id)} className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700">Rollback</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
