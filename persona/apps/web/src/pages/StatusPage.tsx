import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { chatMediaUrl } from '../components/ChatMedia';

interface StatusRow {
  id: string;
  externalMessageId: string;
  senderJid: string;
  senderName: string | null;
  messageType: string;
  text: string;
  media: Record<string, unknown> | null;
  sentAt: string;
}

export function StatusPage() {
  const qc = useQueryClient();
  const [replyTo, setReplyTo] = useState<StatusRow | null>(null);
  const [replyText, setReplyText] = useState('');
  const [postText, setPostText] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [loadingMediaId, setLoadingMediaId] = useState<string | null>(null);
  const [mediaPreview, setMediaPreview] = useState<{ id: string; url: string; type: string; filename: string } | null>(null);

  useEffect(() => {
    const url = mediaPreview?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [mediaPreview?.url]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['status-feed'],
    queryFn: () => apiFetch<{ source: 'gowa' | 'archive'; statuses: StatusRow[] }>('/api/gowa/status-feed'),
    refetchInterval: 15000,
  });

  async function sendReply() {
    if (!replyTo || !replyText.trim()) return;
    setErr(''); setMsg('');
    try {
      await apiFetch('/api/gowa/status/reply', {
        method: 'POST',
        body: JSON.stringify({
          authorJid: replyTo.senderJid,
          statusMessageId: replyTo.externalMessageId,
          text: replyText,
        }),
      });
      setMsg(`Balasan terkirim ke ${replyTo.senderName ?? replyTo.senderJid}`);
      setReplyTo(null);
      setReplyText('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal membalas status');
    }
  }

  async function postStatus() {
    if (!postText.trim()) return;
    setErr(''); setMsg('');
    try {
      await apiFetch('/api/gowa/status/post', {
        method: 'POST',
        body: JSON.stringify({ text: postText }),
      });
      setMsg('Status berhasil diposting.');
      setPostText('');
      qc.invalidateQueries({ queryKey: ['status-feed'] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal posting status');
    }
  }

  async function loadStatusMedia(status: StatusRow) {
    setErr('');
    setMsg('');
    setLoadingMediaId(status.id);
    try {
      const response = await fetch(`${chatMediaUrl('status@broadcast', status.externalMessageId)}&inline=1`, {
        credentials: 'include',
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Gagal mengambil media (${response.status})`);
      }

      const blob = await response.blob();
      const type = blob.type || response.headers.get('content-type') || '';
      if (!type.startsWith('image/') && !type.startsWith('video/')) {
        throw new Error(`GOWA mengembalikan tipe file yang tidak didukung (${type || 'unknown'}).`);
      }

      const disposition = response.headers.get('content-disposition') ?? '';
      const filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? `status-${status.id}`;
      setMediaPreview({ id: status.id, url: URL.createObjectURL(blob), type, filename });
      setMsg('Media status berhasil dimuat.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal memuat media status');
    } finally {
      setLoadingMediaId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-xl font-semibold tracking-tight">Status</h1>
        <p className="text-sm text-zinc-500">
          Status aktif dari perangkat WhatsApp yang ditautkan ke GOWA.
        </p>
        {data?.source === 'archive' && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">GOWA belum bisa diakses. Menampilkan arsip yang masih aktif.</p>}
        </div>
        <button type="button" disabled={isFetching} onClick={() => void refetch()} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm dark:border-zinc-700 disabled:opacity-50">
          {isFetching ? 'Menyinkronkan…' : 'Sinkronkan status'}
        </button>
      </div>

      {msg && <div className="text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-3 rounded-lg">{msg}</div>}
      {err && <div className="text-xs bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 p-3 rounded-lg">{err}</div>}

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-2">
        <div className="text-sm font-semibold">Posting Status Baru</div>
        <textarea
          value={postText}
          onChange={(e) => setPostText(e.target.value)}
          rows={2}
          placeholder="Tulis status teks..."
          className="w-full p-2.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
        />
        <button onClick={postStatus} className="px-4 py-2 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
          Posting Status
        </button>
      </div>

      <div className="space-y-2">
        {isLoading && <div className="text-xs text-zinc-500">Memuat status...</div>}
        {!isLoading && (data?.statuses ?? []).length === 0 && (
          <div className="text-xs text-zinc-500 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            Belum ada status aktif yang tersedia di GOWA.
          </div>
        )}
        {(data?.statuses ?? []).map((s) => {
          const hasMedia = ['image', 'video', 'media', 'sticker'].includes(s.messageType) || /^(image|video)\//.test(s.messageType);
          const preview = mediaPreview?.id === s.id ? mediaPreview : null;
          return (
            <div key={s.id} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold">{s.senderName ?? s.senderJid}</div>
                  <div className="text-[11px] text-zinc-500">
                    {new Date(s.sentAt).toLocaleString()} • {s.messageType}
                  </div>
                </div>
                <div className="flex gap-2">
                  {hasMedia && (
                    <button
                      type="button"
                      disabled={loadingMediaId === s.id}
                      onClick={() => void loadStatusMedia(s)}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700"
                    >
                      {loadingMediaId === s.id ? 'Memuat…' : preview ? 'Muat ulang media' : 'Lihat media'}
                    </button>
                  )}
                  <button
                    onClick={() => { setReplyTo(s); setReplyText(''); }}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Balas
                  </button>
                </div>
              </div>
              {s.text && <div className="text-zinc-700 dark:text-zinc-300">{s.text}</div>}
              {preview && (
                <div className="pt-2">
                  {preview.type.startsWith('video/') ? (
                    <video controls playsInline src={preview.url} className="max-h-[70vh] max-w-full rounded-lg" />
                  ) : (
                    <img src={preview.url} alt="Media status" className="max-h-[70vh] max-w-full rounded-lg object-contain" />
                  )}
                  <a
                    href={preview.url}
                    download={preview.filename}
                    className="mt-2 inline-block px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700"
                  >
                    Unduh media
                  </a>
                </div>
              )}
              {replyTo?.id === s.id && (
                <div className="flex gap-2 pt-1">
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Balas status ini..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
                  />
                  <button onClick={sendReply} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white">Kirim</button>
                  <button onClick={() => setReplyTo(null)} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700">Batal</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
