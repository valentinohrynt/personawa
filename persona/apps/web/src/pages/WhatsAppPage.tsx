import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export function WhatsAppPage() {
  const qc = useQueryClient();
  const [qrUrl, setQrUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [txtChatJid, setTxtChatJid] = useState('');
  const [txtOwnerName, setTxtOwnerName] = useState('');
  const [txtContent, setTxtContent] = useState('');
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [importStarting, setImportStarting] = useState(false);

  const { data: status } = useQuery({
    queryKey: ['wa-status'],
    queryFn: () => apiFetch<{ healthy: boolean; is_connected: boolean; is_logged_in: boolean }>('/api/whatsapp/status'),
    refetchInterval: 8000,
  });

  const { data: imports } = useQuery({
    queryKey: ['wa-imports'],
    queryFn: () => apiFetch<{ imports: Array<{ id: string; source: string; status: string; importedMessages: number; deduplicatedMessages: number }> }>('/api/whatsapp/imports'),
    refetchInterval: 5000,
  });
  const importing = importStarting || (imports?.imports ?? []).some((session) => session.source === 'gowa_history' && session.status === 'running');

  async function importHistory() {
    setImportStarting(true);
    setErrMsg('');
    setMsg('');
    try {
      await apiFetch('/api/whatsapp/import/gowa', { method: 'POST', body: JSON.stringify({ maxMessagesPerChat: 500 }) });
      setMsg('Sinkronisasi riwayat GOWA dimulai.');
      await qc.invalidateQueries({ queryKey: ['wa-imports'] });
    } catch (error) {
      setErrMsg(error instanceof Error ? error.message : 'Gagal memulai sinkronisasi riwayat.');
    } finally {
      setImportStarting(false);
    }
  }

  async function importTxt() {
    await apiFetch('/api/whatsapp/import/txt', {
      method: 'POST',
      body: JSON.stringify({ chatJid: txtChatJid, ownerName: txtOwnerName, content: txtContent }),
    });
    setMsg('WhatsApp .txt export imported.');
    setTxtContent('');
    qc.invalidateQueries({ queryKey: ['wa-imports'] });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">WhatsApp Connections & History</h1>
        <p className="text-sm text-zinc-500">Pair GOWA device and import conversation history</p>
      </div>
      {msg && <div className="text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-3 rounded-lg">{msg}</div>}
      {errMsg && <div className="text-xs bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 p-3 rounded-lg">{errMsg}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold">Device Status</div>
          <div className="text-xs text-zinc-500">
            Healthy: {String(status?.healthy ?? false)} | Connected: {String(status?.is_connected ?? false)} | Logged In: {String(status?.is_logged_in ?? false)}
          </div>
          <div className="flex gap-2">
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true); setErrMsg(''); setMsg('');
                try { const r = await apiFetch<{ qr_link: string }>('/api/whatsapp/qr'); setQrUrl(r.qr_link); }
                catch (e) { setErrMsg(e instanceof Error ? e.message : 'Failed to load QR'); }
                finally { setBusy(false); }
              }}
              className="px-3 py-1.5 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-50"
            >
              {busy ? 'Loading...' : 'Get QR Code'}
            </button>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true); setErrMsg(''); setMsg('');
                try { await apiFetch('/api/whatsapp/reconnect', { method: 'POST' }); setMsg('Reconnect requested.'); }
                catch (e) { setErrMsg(e instanceof Error ? e.message : 'Reconnect failed'); }
                finally { setBusy(false); }
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-50"
            >
              Reconnect
            </button>
          </div>
          {qrUrl && <img src={qrUrl} alt="WhatsApp QR" className="w-48 h-48 rounded-lg border bg-white p-1" />}
          <div className="flex gap-2 pt-2">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="628123456789" className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true); setErrMsg(''); setMsg('');
                try { const r = await apiFetch<{ pair_code: string }>('/api/whatsapp/pair-code', { method: 'POST', body: JSON.stringify({ phone }) }); setPairCode(r.pair_code); }
                catch (e) { setErrMsg(e instanceof Error ? e.message : 'Pair code failed'); }
                finally { setBusy(false); }
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-50"
            >
              Pair Code
            </button>
          </div>
          {pairCode && <div className="text-sm font-mono font-bold">{pairCode}</div>}
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold">History Import</div>
          <p className="text-xs text-zinc-500">Pesan baru muncul otomatis. Gunakan tombol ini untuk mengambil riwayat yang sudah tersimpan di GOWA.</p>
          <button disabled={importing} onClick={() => void importHistory()} className="px-3 py-1.5 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-50">{importing ? 'Sedang mengambil riwayat…' : 'Sinkronkan riwayat GOWA'}</button>
          <div className="pt-2 space-y-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="text-xs font-medium">Import WhatsApp .txt Export</div>
            <input value={txtChatJid} onChange={(e) => setTxtChatJid(e.target.value)} placeholder="Contact JID (e.g. 62812345@s.whatsapp.net)" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
            <input value={txtOwnerName} onChange={(e) => setTxtOwnerName(e.target.value)} placeholder="Your exact sender name in export" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
            <textarea value={txtContent} onChange={(e) => setTxtContent(e.target.value)} rows={3} placeholder="Paste .txt export content..." className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
            <button onClick={importTxt} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Import .txt</button>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
        <div className="text-sm font-semibold mb-2">Recent Import Sessions</div>
        <div className="space-y-2 text-xs">
          {(imports?.imports ?? []).map((imp) => (
            <div key={imp.id} className="flex justify-between border-b border-zinc-100 dark:border-zinc-800 pb-1.5">
              <span>{imp.source} — <strong>{imp.status}</strong></span>
              <span>Imported: {imp.importedMessages} | Deduped: {imp.deduplicatedMessages}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
