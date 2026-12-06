import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export function WhatsAppToolsPage() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMembers, setGroupMembers] = useState('');
  const [groupJid, setGroupJid] = useState('');

  const { data: status } = useQuery({
    queryKey: ['gowa-status'],
    queryFn: () =>
      apiFetch<{ status: Record<string, unknown> | null; info: Record<string, unknown> | null }>('/api/gowa/status'),
    refetchInterval: 15000,
  });

  const { data: metrics } = useQuery({
    queryKey: ['gowa-metrics'],
    queryFn: () => apiFetch<Record<string, unknown>>('/api/gowa/metrics'),
    refetchInterval: 30000,
  });

  const { data: myContacts } = useQuery({
    queryKey: ['gowa-contacts'],
    queryFn: () => apiFetch<{ contacts: Array<Record<string, unknown>> }>('/api/gowa/contacts'),
  });

  const { data: groupInfo } = useQuery({
    queryKey: ['gowa-group', groupJid],
    queryFn: () => apiFetch<Record<string, unknown>>(`/api/gowa/groups/${encodeURIComponent(groupJid)}`),
    enabled: groupJid.length > 5,
  });

  async function act(fn: () => Promise<unknown>, okMessage: string) {
    setErr(''); setMsg('');
    try {
      await fn();
      setMsg(okMessage);
      qc.invalidateQueries({ queryKey: ['gowa-status'] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal');
    }
  }

  async function createGroup() {
    const participants = groupMembers.split(/[,\s]+/).filter(Boolean);
    if (!groupTitle.trim() || participants.length === 0) {
      setErr('Judul grup dan minimal 1 nomor peserta wajib.');
      return;
    }
    await act(
      () => apiFetch('/api/gowa/groups', { method: 'POST', body: JSON.stringify({ title: groupTitle, participants }) }),
      'Grup berhasil dibuat.',
    );
    setGroupTitle('');
    setGroupMembers('');
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">WhatsApp Tools</h1>
        <p className="text-sm text-zinc-500">
          Kontrol GOWA dari dashboard: sesi, metrik, direktori WhatsApp, dan manajemen grup.
        </p>
      </div>

      {msg && <div className="text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-3 rounded-lg">{msg}</div>}
      {err && <div className="text-xs bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 p-3 rounded-lg">{err}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
          <div className="text-sm font-semibold">Sesi WhatsApp</div>
          <pre className="bg-zinc-50 dark:bg-zinc-950 p-3 rounded-lg overflow-auto max-h-40">
{JSON.stringify(status?.status ?? {}, null, 2)}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => act(() => apiFetch('/api/gowa/reconnect', { method: 'POST' }), 'Reconnect diminta.')} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700">Reconnect</button>
            <button
              onClick={() => act(() => apiFetch('/api/gowa/logout', { method: 'POST' }), 'Logout diminta. Pairing ulang di halaman WhatsApp.')}
              className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 dark:border-red-900"
            >
              Logout perangkat
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
          <div className="text-sm font-semibold">Info &amp; Metrik GOWA</div>
          <pre className="bg-zinc-50 dark:bg-zinc-950 p-3 rounded-lg overflow-auto max-h-40">
{JSON.stringify({ info: status?.info ?? {}, metrics }, null, 2)}
          </pre>
        </div>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
        <div className="text-sm font-semibold">Kontak WhatsApp ({myContacts?.contacts.length ?? 0})</div>
        <div className="max-h-52 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
          {(myContacts?.contacts ?? []).slice(0, 80).map((c, i) => (
            <div key={i} className="py-1.5 flex justify-between gap-3">
              <span className="truncate">{String(c.name ?? c.push_name ?? c.jid ?? '-')}</span>
              <span className="font-mono text-[10px] text-zinc-500">{String(c.jid ?? c.phone ?? '')}</span>
            </div>
          ))}
          {(myContacts?.contacts ?? []).length === 0 && (
            <div className="text-zinc-500 py-2">Belum ada data dari endpoint kontak GOWA.</div>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
        <div className="text-sm font-semibold">Grup</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input value={groupTitle} onChange={(e) => setGroupTitle(e.target.value)} placeholder="Nama grup baru" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
          <input value={groupMembers} onChange={(e) => setGroupMembers(e.target.value)} placeholder="Nomor peserta, pisah koma" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
          <button onClick={createGroup} className="px-3 py-2 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">Buat Grup</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <input value={groupJid} onChange={(e) => setGroupJid(e.target.value)} placeholder="Group JID (…@g.us)" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent md:col-span-2" />
          <button
            onClick={() => act(() => apiFetch(`/api/gowa/groups/${encodeURIComponent(groupJid)}/invite`), 'Link undangan diambil.')}
            disabled={groupJid.length < 6}
            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-50"
          >
            Ambil Link Undangan
          </button>
        </div>
        {groupInfo && (
          <pre className="bg-zinc-50 dark:bg-zinc-950 p-3 rounded-lg overflow-auto max-h-56">
{JSON.stringify(groupInfo, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
