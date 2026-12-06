import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

/**
 * Starts a brand-new WhatsApp chat straight from the dashboard.
 * GOWA has no address-book write API, so "add contact + new room" is implemented as:
 * verify the number exists on WhatsApp -> send the first message (which creates the
 * local contact and conversation in our database).
 */
export function NewChatPanel() {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [check, setCheck] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState('');

  async function verify() {
    setErr(''); setStatus(''); setCheck(null);
    if (!phone.trim()) return;
    try {
      const res = await apiFetch<Record<string, unknown>>(`/api/gowa/check?phone=${encodeURIComponent(phone.trim())}`);
      setCheck(res);
      const exists = JSON.stringify(res).toLowerCase().includes('true');
      setStatus(exists ? 'Nomor terdaftar di WhatsApp.' : 'Nomor belum tentu terdaftar — cek respons di bawah.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal mengecek nomor');
    }
  }

  async function startChat() {
    setErr(''); setStatus('');
    if (!phone.trim() || !message.trim()) {
      setErr('Nomor dan pesan pertama wajib diisi.');
      return;
    }
    try {
      await apiFetch('/api/gowa/send', {
        method: 'POST',
        body: JSON.stringify({ jid: phone.trim(), text: message.trim() }),
      });
      if (name.trim()) {
        const contacts = await apiFetch<{ contacts: Array<{ id: string; jid: string }> }>(
          `/api/contacts?type=all&search=${encodeURIComponent(phone.trim())}`,
        );
        const created = contacts.contacts.find((c) => c.jid.startsWith(phone.trim()));
        if (created) {
          await apiFetch(`/api/contacts/${created.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ displayName: name.trim() }),
          });
        }
      }
      setStatus('Chat baru dibuat dan pesan terkirim.');
      setPhone(''); setName(''); setMessage(''); setCheck(null);
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal memulai chat');
    }
  }

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2 text-xs">
      <div className="text-sm font-semibold">Mulai Chat / Tambah Kontak</div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="628xxxxxxxxxx" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama kontak (opsional)" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
        <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Pesan pertama" className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent md:col-span-2" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={verify} className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700">Cek nomor</button>
        <button onClick={startChat} className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">Mulai chat</button>
      </div>
      {status && <div className="text-emerald-600">{status}</div>}
      {err && <div className="text-red-600">{err}</div>}
      {check && (
        <pre className="bg-zinc-50 dark:bg-zinc-950 p-2 rounded-lg overflow-auto max-h-28">{JSON.stringify(check, null, 2)}</pre>
      )}
    </div>
  );
}
