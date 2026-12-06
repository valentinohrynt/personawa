import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export function WhitelistCard({
  enabled,
  jids,
  onUpdate,
}: {
  enabled: boolean;
  jids: string[];
  onUpdate: (key: string, value: unknown) => void;
}) {
  const [search, setSearch] = useState('');
  const { data: convData } = useQuery({
    queryKey: ['conversations-settings'],
    queryFn: () =>
      apiFetch<{ conversations: Array<{ id: string; chatJid: string; title: string | null }> }>('/api/conversations'),
  });

  function toggleJid(jid: string) {
    const next = jids.includes(jid) ? jids.filter((j) => j !== jid) : [...jids, jid];
    onUpdate('reply_whitelist_jids', next);
  }

  const filtered = (convData?.conversations ?? []).filter((c) =>
    (c.title ?? c.chatJid).toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">Reply Whitelist ({jids.length} selected)</div>
          <div className="text-zinc-500">
            When enabled, the bot ONLY replies to checked contacts and ignores everyone else.
          </div>
        </div>
        <label className="flex items-center gap-2 font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onUpdate('reply_whitelist_enabled', e.target.checked)}
          />
          Enable Whitelist
        </label>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search contacts to allow..."
        className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
      />

      <div className="max-h-64 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-100 dark:border-zinc-800 rounded-lg">
        {filtered.map((c) => (
          <label
            key={c.id}
            className="flex items-center justify-between px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 cursor-pointer"
          >
            <div>
              <div className="font-medium">{c.title ?? c.chatJid}</div>
              <div className="text-[11px] text-zinc-500">{c.chatJid}</div>
            </div>
            <input
              type="checkbox"
              checked={jids.includes(c.chatJid)}
              onChange={() => toggleJid(c.chatJid)}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
