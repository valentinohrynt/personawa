import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { ContactTable } from '../components/ContactTable';
import { NewChatPanel } from '../components/NewChatPanel';
import type { ContactRow } from '../components/ContactTable';

type Tab = 'person' | 'group' | 'all';

export function ContactsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('person');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'name' | 'recent'>('name');

  const { data, isLoading } = useQuery({
    queryKey: ['contacts', tab, search, sort],
    queryFn: () =>
      apiFetch<{ contacts: ContactRow[]; total: number }>(
        `/api/contacts?type=${tab}&sort=${sort}&search=${encodeURIComponent(search)}&limit=300`,
      ),
  });

  async function patch(id: string, body: Record<string, unknown>) {
    await apiFetch(`/api/contacts/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    qc.invalidateQueries({ queryKey: ['contacts'] });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Contacts</h1>
          <p className="text-sm text-zinc-500">
            Direktori kontak (orang &amp; grup). Berbeda dari <strong>Conversations</strong> yang berisi ruang chat.
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          {(['person', 'group', 'all'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg border ${
                tab === t
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                  : 'border-zinc-200 dark:border-zinc-700'
              }`}
            >
              {t === 'person' ? 'Personal' : t === 'group' ? 'Grup' : 'Semua'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama, nomor, atau JID..."
          className="flex-1 min-w-56 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as 'name' | 'recent')}
          className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
        >
          <option value="name">Urut nama</option>
          <option value="recent">Urut aktivitas</option>
        </select>
        <div className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800">{data?.total ?? 0} kontak</div>
      </div>

      <NewChatPanel />

      <ContactTable contacts={data?.contacts ?? []} loading={isLoading} onPatch={patch} />

      <p className="text-[11px] text-zinc-500">
        <strong>Contacts</strong> = daftar orang/grup (identitas). <strong>Conversations</strong> = ruang chat yang punya
        riwayat pesan. Satu kontak bisa ada di Contacts walau belum punya chat.
      </p>
    </div>
  );
}
