import { useState } from 'react';

export interface ContactRow {
  id: string;
  jid: string;
  lid: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  pushName: string | null;
  isGroup: boolean;
  learningEligible: boolean;
  aiMode: string;
  relationshipType: string | null;
  messageCount: number;
  lastMessageAt: string | null;
  conversationId: string | null;
  hasUnnamedNumber: boolean;
}

const MODES = ['inherit', 'disabled', 'observe', 'draft', 'assisted', 'automatic'];

export function ContactTable({
  contacts,
  loading,
  onPatch,
}: {
  contacts: ContactRow[];
  loading: boolean;
  onPatch: (id: string, body: Record<string, unknown>) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
      <table className="w-full text-xs text-left">
        <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800">
          <tr>
            <th className="p-3">Nama</th>
            <th className="p-3">Nomor</th>
            <th className="p-3">JID / LID</th>
            <th className="p-3">Relasi</th>
            <th className="p-3">Pesan</th>
            <th className="p-3">Terakhir</th>
            <th className="p-3">Belajar</th>
            <th className="p-3">Mode AI</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {loading && (
            <tr><td colSpan={8} className="p-4 text-center text-zinc-500">Memuat...</td></tr>
          )}
          {!loading && contacts.length === 0 && (
            <tr><td colSpan={8} className="p-4 text-center text-zinc-500">Belum ada kontak.</td></tr>
          )}
          {contacts.map((c) => (
            <tr key={c.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
              <td className="p-3">
                {editingId === c.id ? (
                  <span className="flex gap-1">
                    <input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-600 bg-transparent w-40"
                    />
                    <button
                      onClick={() => {
                        if (nameDraft.trim()) onPatch(c.id, { displayName: nameDraft.trim() });
                        setEditingId(null);
                      }}
                      className="px-2 py-1 rounded bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    >
                      OK
                    </button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span className={c.hasUnnamedNumber ? 'font-mono text-zinc-500' : 'font-medium'}>
                      {c.isGroup ? '👥 ' : ''}{c.displayName ?? c.jid}
                    </span>
                    <button
                      onClick={() => { setEditingId(c.id); setNameDraft(c.displayName ?? ''); }}
                      className="text-[10px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      title="Ubah nama tampilan"
                    >
                      ✎
                    </button>
                  </span>
                )}
              </td>
              <td className="p-3 text-zinc-500">{c.phoneNumber ?? '—'}</td>
              <td className="p-3">
                <div className="font-mono text-[10px] text-zinc-500">{c.jid}</div>
                {c.lid && <div className="font-mono text-[10px] text-zinc-400">LID: {c.lid}</div>}
              </td>
              <td className="p-3 text-zinc-500">{c.relationshipType ?? 'unknown'}</td>
              <td className="p-3">{c.messageCount}</td>
              <td className="p-3 text-zinc-500">
                {c.lastMessageAt ? new Date(c.lastMessageAt).toLocaleDateString() : '—'}
              </td>
              <td className="p-3">
                <input
                  type="checkbox"
                  checked={c.learningEligible}
                  onChange={(e) => onPatch(c.id, { learningEligible: e.target.checked })}
                />
              </td>
              <td className="p-3">
                <select
                  value={c.aiMode}
                  onChange={(e) => onPatch(c.id, { aiMode: e.target.value })}
                  className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
