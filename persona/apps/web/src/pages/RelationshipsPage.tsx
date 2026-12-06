import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface RelRow {
  contactId: string;
  jid: string;
  displayName: string | null;
  relationshipType: string | null;
  tonePreference: string | null;
  enabled: boolean | null;
}

export function RelationshipsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['relationships'],
    queryFn: () => apiFetch<{ relationships: RelRow[] }>('/api/relationships'),
  });

  async function updateType(contactId: string, relationshipType: string) {
    await apiFetch(`/api/relationships/${contactId}`, {
      method: 'PUT',
      body: JSON.stringify({ relationshipType, ownerApproved: true, enabled: true }),
    });
    qc.invalidateQueries({ queryKey: ['relationships'] });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Relationship Profiles</h1>
        <p className="text-sm text-zinc-500">Contact-scoped tone and relationship classification</p>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <table className="w-full text-xs text-left">
          <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800">
            <tr>
              <th className="p-3">Contact</th>
              <th className="p-3">JID</th>
              <th className="p-3">Relationship</th>
              <th className="p-3">Tone</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {(data?.relationships ?? []).map((r) => (
              <tr key={r.contactId}>
                <td className="p-3 font-medium">{r.displayName ?? r.jid}</td>
                <td className="p-3 text-zinc-500">{r.jid}</td>
                <td className="p-3">
                  <select
                    value={r.relationshipType ?? 'unknown'}
                    onChange={(e) => updateType(r.contactId, e.target.value)}
                    className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent"
                  >
                    {['unknown', 'close_friend', 'family', 'acquaintance', 'coworker', 'professional', 'partner'].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </td>
                <td className="p-3 text-zinc-500">{r.tonePreference ?? 'natural'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
