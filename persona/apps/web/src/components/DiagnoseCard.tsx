import { useState } from 'react';
import { apiFetch } from '../lib/api';

export function DiagnoseCard({ conversationId }: { conversationId: string }) {
  const [data, setData] = useState<{
    willReply: boolean;
    effectiveMode: string;
    blockers: string[];
    latestMessage: { direction: string; text: string } | null;
    lastGeneration: { status: string; action: string } | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  if (!conversationId) return null;

  if (!data) {
    return (
      <button
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          try {
            setData(await apiFetch(`/api/conversations/${conversationId}/diagnose`));
          } finally {
            setLoading(false);
          }
        }}
        className="px-2.5 py-1 text-xs rounded-md border border-zinc-200 dark:border-zinc-700 disabled:opacity-50"
      >
        {loading ? 'Checking...' : 'Why no reply?'}
      </button>
    );
  }

  return (
    <div
      className={`text-xs rounded-lg p-3 space-y-1 border ${
        data.willReply
          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
      }`}
    >
      <div className="font-semibold">
        {data.willReply ? 'Bot akan membalas pesan berikutnya' : 'Bot TIDAK akan membalas'} — mode:{' '}
        {data.effectiveMode}
      </div>      {data.blockers.length > 0 && (
        <ul className="list-disc pl-4 space-y-0.5">
          {data.blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {data.latestMessage && (
        <div className="text-zinc-500">
          Pesan terakhir: {data.latestMessage.direction} — {data.latestMessage.text || '(kosong)'}
        </div>
      )}
      {data.lastGeneration && (
        <div className="text-zinc-500">
          Generasi terakhir: {data.lastGeneration.status} ({data.lastGeneration.action})
        </div>
      )}
      <button onClick={() => setData(null)} className="underline text-zinc-500 pt-1">
        tutup
      </button>
    </div>
  );
}
