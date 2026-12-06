import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface MemoryRow {
  id: string;
  memoryType: string;
  content: string;
  confidence: number;
  ownerApproved: boolean;
  isActive: boolean;
  contactId: string | null;
}

export function MemoriesPage() {
  const qc = useQueryClient();
  const [content, setContent] = useState('');
  const [memoryType, setMemoryType] = useState('semantic');

  const { data } = useQuery({
    queryKey: ['memories'],
    queryFn: () => apiFetch<{ memories: MemoryRow[] }>('/api/memories'),
  });

  async function addMemory() {
    if (!content.trim()) return;
    await apiFetch('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ memoryType, content, ownerApproved: true }),
    });
    setContent('');
    qc.invalidateQueries({ queryKey: ['memories'] });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Memory Explorer</h1>
        <p className="text-sm text-zinc-500">Inspect, approve, edit, or delete episodic, semantic, and relationship memories</p>
      </div>
      <div className="flex gap-2">
        <select value={memoryType} onChange={(e) => setMemoryType(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900">
          {['semantic', 'episodic', 'relationship', 'style', 'behavioral'].map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <input value={content} onChange={(e) => setContent(e.target.value)} placeholder="Add verified owner fact..." className="flex-1 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
        <button onClick={addMemory} className="px-4 py-2 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">Add</button>
      </div>

      <div className="space-y-2">
        {(data?.memories ?? []).map((m) => (
          <div key={m.id} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 font-medium mr-2">{m.memoryType}</span>
              <span>{m.content}</span>
              <span className="ml-2 text-zinc-400">({m.contactId ? 'Contact-scoped' : 'Global'})</span>
              {!m.ownerApproved && (
                <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  pending
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="checkbox"
                checked={m.isActive}
                title="Aktif dipakai di prompt"
                onChange={(e) =>
                  apiFetch(`/api/memories/${m.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isActive: e.target.checked }),
                  }).then(() => qc.invalidateQueries({ queryKey: ['memories'] }))
                }
              />
              {!m.ownerApproved && (
                <button
                  onClick={() =>
                    apiFetch(`/api/memories/${m.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ ownerApproved: true, isActive: true }),
                    }).then(() => qc.invalidateQueries({ queryKey: ['memories'] }))
                  }
                  className="px-2 py-1 rounded bg-emerald-600 text-white"
                >
                  Setujui
                </button>
              )}
              <button onClick={() => apiFetch(`/api/memories/${m.id}`, { method: 'DELETE' }).then(() => qc.invalidateQueries({ queryKey: ['memories'] }))} className="text-red-600 hover:underline">Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
