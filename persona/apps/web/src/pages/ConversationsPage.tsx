import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Download, Mic, MessageCircle, MoreHorizontal, Paperclip, Reply, Search, Send, StopCircle, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { DiagnoseCard } from '../components/DiagnoseCard';
import { DraftCard, type DraftRow } from '../components/DraftCard';
import { ChatMedia, chatMediaUrl, isChatMedia } from '../components/ChatMedia';
import { recordedAudioToWav } from '../lib/voice-note';

interface ConversationRow {
  id: string;
  chatJid: string;
  title: string | null;
  isGroup: boolean;
  effectiveMode: string;
  contactId: string;
  contactMode: string;
  takeoverActive: boolean | null;
  lastMessageAt: string | null;
  lastMessageText: string | null;
  lastMessageDirection: string | null;
}

interface MessageRow {
  id: string;
  externalMessageId: string;
  direction: string;
  authorship: string;
  messageType: string;
  originalText: string;
  normalizedText: string;
  mediaMetadata: Record<string, unknown> | null;
  isEdited: boolean;
  sentAt: string;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂'];
const timeFormat = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
const modeLabels: Record<string, string> = {
  automatic: 'Balasan otomatis', disabled: 'AI nonaktif', observe: 'Mode pantau',
  manual_takeover: 'Balasan manual', assisted: 'Mode asisten', draft: 'Mode draf',
};
const fieldClass = 'rounded-xl border border-zinc-200 bg-white px-3 py-2 text-base outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 md:text-sm';
const iconButton = 'grid size-11 shrink-0 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800';
const menuButton = 'w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-indigo-50 dark:hover:bg-zinc-800';

function avatarTitle(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase() || '•';
}

function Avatar({ name, small }: { name: string; small?: boolean }) {
  return <span aria-hidden="true" className={'grid shrink-0 place-items-center rounded-2xl bg-indigo-100 font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 ' + (small ? 'size-10 text-xs' : 'size-12 text-sm')}>{avatarTitle(name)}</span>;
}

function messageText(message: MessageRow) {
  return message.normalizedText || message.originalText || '[' + message.messageType + ']';
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts: string[] = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(parts.join(''));
}

export function ConversationsPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('chat') ?? '';
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [voiceNote, setVoiceNote] = useState(false);
  const [mediaKind, setMediaKind] = useState<'image' | 'video' | 'file' | 'audio'>('image');
  const [showMedia, setShowMedia] = useState(false);
  const [editingMessage, setEditingMessage] = useState<MessageRow | null>(null);
  const [editText, setEditText] = useState('');
  const [recording, setRecording] = useState(false);
  const [actionError, setActionError] = useState('');
  const [sending, setSending] = useState(false);
  const [endingTakeovers, setEndingTakeovers] = useState(false);
  const [takeoverNotice, setTakeoverNotice] = useState('');
  const transcript = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordingStream = useRef<MediaStream | null>(null);
  const recordingChunks = useRef<Blob[]>([]);
  const recordingChatId = useRef('');
  const activeChatId = useRef(selectedId);
  const recordingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  activeChatId.current = selectedId;

  const { data: convData, isPending: loadingChats, isError: chatError } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiFetch<{ conversations: ConversationRow[] }>('/api/conversations'),
    refetchInterval: 8000,
  });
  const { data: msgData, isPending: loadingMessages, isError: messageError } = useQuery({
    queryKey: ['messages', selectedId],
    queryFn: () => apiFetch<{ messages: MessageRow[]; drafts: DraftRow[] }>('/api/conversations/' + selectedId + '/messages'),
    enabled: Boolean(selectedId),
    refetchInterval: 4000,
  });

  const chats = convData?.conversations ?? [];
  const filteredChats = chats.filter((chat) => ((chat.title ?? '') + ' ' + chat.chatJid).toLowerCase().includes(search.trim().toLowerCase()));
  const selected = chats.find((chat) => chat.id === selectedId);
  const rows = msgData?.messages ?? [];
  const drafts = msgData?.drafts.filter((draft) => draft.status === 'pending_review' && draft.generatedMessages.length > 0) ?? [];
  const latestId = rows.at(-1)?.id;
  const latestDraftId = drafts[0]?.id;

  useEffect(() => {
    setReplyText('');
    setReplyTo(null);
    setMediaUrl('');
    setMediaFile(null);
    setVoiceNote(false);
    recordingChatId.current = '';
    if (recordingTimer.current) clearTimeout(recordingTimer.current);
    recordingTimer.current = null;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recordingStream.current?.getTracks().forEach((track) => track.stop());
    recordingStream.current = null;
    setRecording(false);
    setShowMedia(false);
    setEditingMessage(null);
    setEditText('');
    setActionError('');
    stickToBottom.current = true;
  }, [selectedId]);

  useEffect(() => () => {
    if (recordingTimer.current) clearTimeout(recordingTimer.current);
    recordingChatId.current = '';
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recordingStream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    const node = transcript.current;
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight;
  }, [selectedId, latestId, latestDraftId]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['messages', selectedId] });
  const goToChat = (id: string) => setParams(id ? { chat: id } : {});
  const closeChat = () => setParams({}, { replace: true });

  async function chatAction(path: string, body?: unknown, method = 'POST') {
    setActionError('');
    try {
      await apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['conversations'] })]);
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Tindakan gagal');
      return false;
    }
  }

  async function sendFromComposer() {
    if (!selected || sending || (!replyText.trim() && !mediaUrl.trim() && !mediaFile)) return;
    setSending(true);
    try {
      let sent: boolean;
      if (mediaFile || mediaUrl.trim()) {
        const uploadFile = mediaFile && voiceNote && mediaFile.type !== 'audio/wav'
          ? await recordedAudioToWav(mediaFile)
          : mediaFile;
        sent = await chatAction('/api/gowa/send-media', {
          jid: selected.chatJid,
          kind: mediaKind,
          url: uploadFile ? undefined : mediaUrl.trim(),
          base64: uploadFile ? await fileToBase64(uploadFile) : undefined,
          mimeType: uploadFile?.type || undefined,
          filename: uploadFile?.name,
          caption: replyText.trim() || undefined,
          replyMessageId: replyTo?.externalMessageId,
          ptt: voiceNote,
        });
      } else {
        sent = await chatAction('/api/gowa/send', {
          jid: selected.chatJid,
          text: replyText.trim(),
          replyMessageId: replyTo?.externalMessageId,
        });
      }
      if (sent) {
        setReplyText('');
        setReplyTo(null);
        setMediaUrl('');
        setMediaFile(null);
        setVoiceNote(false);
        if (mediaInput.current) mediaInput.current.value = '';
        setShowMedia(false);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Pesan gagal dikirim.');
    } finally {
      setSending(false);
    }
  }

  function chooseMedia(file: File | undefined) {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setActionError('Ukuran lampiran maksimal 6 MB.');
      if (mediaInput.current) mediaInput.current.value = '';
      return;
    }
    if (file.type.startsWith('video/') && !['video/mp4', 'video/x-matroska', 'video/avi', 'video/x-msvideo'].includes(file.type)) {
      setActionError('Format video belum didukung. Gunakan MP4, MKV, atau AVI.');
      if (mediaInput.current) mediaInput.current.value = '';
      return;
    }
    setActionError('');
    setMediaFile(file);
    setMediaUrl('');
    setVoiceNote(false);
    setMediaKind(file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'file');
    setShowMedia(true);
  }

  async function toggleVoiceRecording() {
    setActionError('');
    if (recording && recorder.current) {
      if (recordingTimer.current) clearTimeout(recordingTimer.current);
      recordingTimer.current = null;
      recorder.current.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setActionError('Browser ini tidak mendukung perekaman voice note.');
      return;
    }
    if (!window.isSecureContext) {
      setActionError('Perekaman mikrofon butuh HTTPS atau localhost. Pilih file audio, lalu aktifkan "Kirim sebagai voice note" untuk jaringan LAN HTTP.');
      return;
    }
    try {
      const chatBeingRecorded = activeChatId.current;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (activeChatId.current !== chatBeingRecorded) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recordingChatId.current = chatBeingRecorded;
      recordingStream.current = stream;
      recordingChunks.current = [];
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type));
      const activeRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.current = activeRecorder;
      activeRecorder.ondataavailable = (event) => { if (event.data.size) recordingChunks.current.push(event.data); };
      activeRecorder.onerror = () => setActionError('Perekaman voice note gagal.');
      activeRecorder.onstop = () => {
        if (recordingTimer.current) clearTimeout(recordingTimer.current);
        recordingTimer.current = null;
        stream.getTracks().forEach((track) => track.stop());
        recordingStream.current = null;
        recorder.current = null;
        setRecording(false);
        if (recordingChatId.current !== chatBeingRecorded) return;
        void (async () => {
          try {
            const blob = new Blob(recordingChunks.current, { type: activeRecorder.mimeType || 'audio/webm' });
            const file = await recordedAudioToWav(blob);
            setMediaFile(file);
            setMediaUrl('');
            setMediaKind('audio');
            setVoiceNote(true);
            setShowMedia(true);
          } catch (error) {
            setActionError(error instanceof Error ? error.message : 'Voice note gagal diproses.');
          }
        })();
      };
      activeRecorder.start();
      setRecording(true);
      recordingTimer.current = setTimeout(() => {
        if (activeRecorder.state === 'recording') {
          activeRecorder.stop();
          setRecording(false);
        }
      }, 180_000);
      setMediaFile(null);
      setMediaUrl('');
      setMediaKind('audio');
      setVoiceNote(false);
      setShowMedia(true);
    } catch (error) {
      recordingStream.current?.getTracks().forEach((track) => track.stop());
      recordingStream.current = null;
      recorder.current = null;
      setRecording(false);
      setActionError(error instanceof Error ? error.message : 'Akses mikrofon ditolak.');
    }
  }

  async function editMessage(message: MessageRow) {
    if (!editText.trim()) return;
    const ok = await chatAction('/api/gowa/messages/' + encodeURIComponent(message.externalMessageId) + '/edit', {
      phone: selected!.chatJid,
      message: editText.trim(),
    });
    if (ok) {
      setEditingMessage(null);
      setEditText('');
    }
  }

  async function revokeMessage(message: MessageRow) {
    if (!window.confirm('Tarik pesan ini untuk semua orang?')) return;
    await chatAction('/api/gowa/messages/' + encodeURIComponent(message.externalMessageId) + '/revoke', {
      phone: selected!.chatJid,
    });
  }

  async function endAllTakeovers() {
    if (!window.confirm('Akhiri semua pengambilalihan manual? Balasan otomatis dapat kembali aktif untuk kontak dalam whitelist.')) return;
    setTakeoverNotice('');
    setEndingTakeovers(true);
    try {
      const result = await apiFetch<{ endedCount: number }>('/api/conversations/takeover/end-all', { method: 'POST' });
      setTakeoverNotice('Pengambilalihan diakhiri untuk ' + result.endedCount + ' chat.');
      await qc.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      setTakeoverNotice(error instanceof Error ? error.message : 'Gagal mengakhiri pengambilalihan.');
    } finally {
      setEndingTakeovers(false);
    }
  }

  const chatTitle = selected?.title ?? selected?.chatJid ?? '';

  return (
    <div className="flex h-full min-h-0 bg-white dark:bg-zinc-900">
      <section aria-label="Daftar percakapan" className={(selectedId ? 'hidden md:flex' : 'flex') + ' h-full w-full shrink-0 flex-col border-zinc-200 dark:border-zinc-800 md:w-[20rem] md:border-r xl:w-[23rem]'}>
        <div className="border-b border-zinc-100 px-4 pb-4 pt-5 dark:border-zinc-800">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Chat</h1>
            <details className="relative">
              <summary className={iconButton + ' cursor-pointer list-none'} aria-label="Opsi daftar chat"><MoreHorizontal className="size-5" /></summary>
              <div className="absolute right-0 z-10 w-52 rounded-xl border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                <button type="button" onClick={() => void endAllTakeovers()} disabled={endingTakeovers} className={menuButton}>
                  {endingTakeovers ? 'Mengakhiri…' : 'Akhiri semua takeover'}
                </button>
              </div>
            </details>
          </div>
          <label className="flex min-h-11 items-center gap-3 rounded-xl bg-zinc-100 px-3 text-zinc-500 focus-within:ring-2 focus-within:ring-indigo-500 dark:bg-zinc-800">
            <Search className="size-4 shrink-0" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama atau nomor" aria-label="Cari chat" className="min-w-0 flex-1 bg-transparent py-2 text-base text-zinc-900 outline-none dark:text-zinc-100 md:text-sm" />
          </label>
          {takeoverNotice && <p role="status" className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{takeoverNotice}</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2">
          {loadingChats && <p className="p-4 text-sm text-zinc-500">Memuat chat…</p>}
          {chatError && <p role="alert" className="p-4 text-sm text-red-600">Daftar chat gagal dimuat.</p>}
          {!loadingChats && !chatError && filteredChats.length === 0 && <p className="p-4 text-sm text-zinc-500">{search ? 'Tidak ada chat yang cocok.' : 'Belum ada percakapan.'}</p>}
          {filteredChats.map((chat) => {
            const name = chat.title ?? chat.chatJid;
            return (
              <button type="button" key={chat.id} aria-current={chat.id === selectedId ? 'true' : undefined} onClick={() => goToChat(chat.id)}
                className={'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800 ' + (chat.id === selectedId ? 'bg-indigo-50 dark:bg-indigo-950/60' : '')}>
                <Avatar name={name} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
                    {chat.lastMessageAt && <time dateTime={chat.lastMessageAt} className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">{new Date(chat.lastMessageAt).toDateString() === new Date().toDateString() ? timeFormat.format(new Date(chat.lastMessageAt)) : dateFormat.format(new Date(chat.lastMessageAt))}</time>}
                  </span>
                  <span className="mt-1 block truncate text-sm text-zinc-500 dark:text-zinc-400">
                    {chat.lastMessageText ? (chat.lastMessageDirection === 'outbound' ? 'Kamu: ' : '') + chat.lastMessageText : 'Belum ada pesan'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Percakapan" className={(selectedId ? 'flex' : 'hidden md:flex') + ' min-h-0 min-w-0 flex-1 flex-col bg-[#f3f3fa] dark:bg-[#141420]'}>
        {!selected ? (
          <div className="grid h-full place-items-center p-6 text-center">
            <div>
              <MessageCircle className="mx-auto mb-4 size-10 text-indigo-600 dark:text-indigo-400" strokeWidth={1.5} />
              <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{selectedId && loadingChats ? 'Memuat chat…' : 'Pilih percakapan'}</p>
              {selectedId && !loadingChats && <button type="button" className="mt-4 rounded-lg px-4 py-2 text-sm text-indigo-700 dark:text-indigo-300" onClick={closeChat}>Kembali ke daftar chat</button>}
            </div>
          </div>
        ) : (
          <>
            <header className="z-10 flex shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-2 py-2 dark:border-zinc-800 dark:bg-zinc-900 sm:gap-3 sm:px-4">
              <button type="button" className={iconButton + ' md:hidden'} aria-label="Kembali ke daftar chat" onClick={closeChat}><ArrowLeft className="size-5" /></button>
              <Avatar name={chatTitle} small />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold sm:text-base">{chatTitle}</h2>
                <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">{selected.takeoverActive ? 'Pengambilalihan manual' : modeLabels[selected.effectiveMode] ?? selected.effectiveMode}</p>
              </div>
              <button type="button" onClick={() => void chatAction('/api/conversations/' + selected.id + '/regenerate')} className="hidden rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 xl:block">Buat draf</button>
              <details className="relative">
                <summary className={iconButton + ' cursor-pointer list-none'} aria-label="Opsi percakapan"><MoreHorizontal className="size-5" /></summary>
                <div className="absolute right-0 z-20 w-52 max-w-[calc(100vw-1rem)] rounded-xl border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                  <button type="button" className={menuButton + ' xl:hidden'} onClick={() => void chatAction('/api/conversations/' + selected.id + '/regenerate')}>Buat draf</button>
                  <button type="button" className={menuButton} onClick={() => void chatAction('/api/conversations/' + selected.id + '/takeover', { active: !selected.takeoverActive })}>{selected.takeoverActive ? 'Akhiri takeover' : 'Ambil alih secara manual'}</button>
                  {([['read', 'Tandai dibaca'], ['archive', 'Arsipkan'], ['pin', 'Sematkan']] as const).map(([action, title]) => (
                    <button type="button" key={action} className={menuButton} onClick={() => void chatAction('/api/gowa/chats/' + encodeURIComponent(selected.chatJid) + '/' + action, { value: true })}>{title}</button>
                  ))}
                  <label className="block px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">
                    Mode AI kontak
                    <select value={selected.contactMode} onChange={(e) => void chatAction('/api/contacts/' + selected.contactId, { aiMode: e.target.value }, 'PATCH')} className={fieldClass + ' mt-1 w-full'}>
                      <option value="inherit">Ikuti pengaturan global</option>
                      {Object.entries(modeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <div className="px-3 py-2"><DiagnoseCard key={selected.id} conversationId={selected.id} /></div>
                </div>
              </details>
            </header>
            {actionError && <p role="alert" className="mx-3 my-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{actionError}</p>}
            <div ref={transcript} aria-label="Riwayat pesan" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6"
              onScroll={(e) => {
                const node = e.currentTarget;
                stickToBottom.current = node.scrollHeight - node.clientHeight - node.scrollTop < 80;
              }}>
              {loadingMessages && <p className="text-center text-sm text-zinc-500">Memuat pesan…</p>}
              {messageError && <p role="alert" className="text-center text-sm text-red-600">Pesan gagal dimuat.</p>}
              {!loadingMessages && !messageError && !rows.length && <p className="text-center text-sm text-zinc-500">Belum ada pesan.</p>}
              <div className="mx-auto max-w-4xl space-y-2">
                {rows.map((message, index) => {
                  const date = new Date(message.sentAt);
                  const outgoing = message.direction === 'outbound';
                  const previous = rows[index - 1];
                  const showDate = !previous || new Date(previous.sentAt).toDateString() !== date.toDateString();
                  const kind = typeof message.mediaMetadata?.kind === 'string' && isChatMedia(message.mediaMetadata.kind)
                    ? message.mediaMetadata.kind : message.messageType;
                  const hasMedia = isChatMedia(kind);
                  return (
                    <div key={message.id}>
                      {showDate && <div className="my-4 text-center"><time dateTime={message.sentAt} className="rounded-full bg-white/90 px-3 py-1.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{dateFormat.format(date)}</time></div>}
                      <div className={'flex ' + (outgoing ? 'justify-end' : 'justify-start')}>
                        <div className={'relative min-w-0 max-w-[88%] rounded-2xl px-3 py-2.5 shadow-xs sm:max-w-[74%] ' + (outgoing ? 'rounded-br-md bg-indigo-100 text-indigo-950 dark:bg-indigo-900 dark:text-indigo-50' : 'rounded-bl-md bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100')}>
                          {editingMessage?.id === message.id ? (
                            <form className="min-w-56 space-y-2" onSubmit={(event) => { event.preventDefault(); void editMessage(message); }}>
                              <textarea aria-label="Edit pesan" value={editText} onChange={(event) => setEditText(event.target.value)} rows={3} maxLength={4000} className={fieldClass + ' w-full resize-y'} />
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => { setEditingMessage(null); setEditText(''); }} className="rounded-lg px-3 py-2 text-xs">Batal</button>
                                <button type="submit" disabled={!editText.trim()} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs text-white disabled:opacity-50">Simpan edit</button>
                              </div>
                            </form>
                          ) : <>
                            {hasMedia && <ChatMedia key={message.id} chatJid={selected.chatJid} messageId={message.externalMessageId} kind={kind} />}
                            {(!hasMedia || message.originalText.trim()) && <p className="whitespace-pre-wrap break-words pr-1 text-[15px] leading-relaxed [overflow-wrap:anywhere]">{hasMedia ? message.originalText : messageText(message)}</p>}
                            {message.mediaMetadata?.ptt === true && <span className="text-[10px] text-zinc-500">Voice note</span>}
                          </>}
                          <div className="mt-1 flex items-center justify-end gap-1.5 pl-2 text-[11px] text-zinc-600 dark:text-zinc-300">
                            {message.isEdited && <span>Diedit</span>}
                            {message.authorship.startsWith('ai_') && <span>AI</span>}
                            <time dateTime={message.sentAt}>{timeFormat.format(date)}</time>
                            {outgoing && <Check className="size-3.5" aria-label="Pesan keluar" />}
                            <details className="relative">
                              <summary aria-label="Opsi pesan" className="-mr-1 grid size-7 cursor-pointer list-none place-items-center rounded-md hover:bg-zinc-500/10"><ChevronDown className="size-4" /></summary>
                              <div className={(outgoing ? 'right-0' : 'left-0') + ' absolute bottom-full z-10 mb-1 flex items-center rounded-lg border border-zinc-200 bg-white p-0.5 text-zinc-900 shadow-md dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100'}>
                                <button type="button" aria-label="Balas pesan ini" onClick={() => { setReplyTo(message); composer.current?.focus(); }} className="grid size-10 place-items-center"><Reply className="size-4" /></button>
                                {QUICK_REACTIONS.map((reaction) => <button type="button" key={reaction} aria-label={'Reaksi ' + reaction} onClick={() => void chatAction('/api/gowa/messages/' + encodeURIComponent(message.externalMessageId) + '/react', { phone: selected.chatJid, reaction })} className="size-9 text-base">{reaction}</button>)}
                                {hasMedia && <a aria-label="Unduh media" href={chatMediaUrl(selected.chatJid, message.externalMessageId)} className="grid size-10 place-items-center"><Download className="size-4" /></a>}
                                {outgoing && message.messageType === 'text' && <button type="button" aria-label="Edit pesan" onClick={() => { setEditingMessage(message); setEditText(message.originalText); }} className="rounded-md px-3 py-2 text-xs">Edit</button>}
                                {outgoing && <button type="button" aria-label="Tarik pesan" onClick={() => void revokeMessage(message)} className="rounded-md px-3 py-2 text-xs text-red-600">Tarik</button>}
                              </div>
                            </details>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {drafts.map((draft) => <DraftCard key={draft.id} conversationId={selectedId} draft={draft} onDone={refresh} />)}
              </div>
            </div>
            <form className="shrink-0 border-t border-zinc-200 bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] dark:border-zinc-800 dark:bg-zinc-900 sm:px-4"
              onSubmit={(e) => { e.preventDefault(); void sendFromComposer(); }}>
              {replyTo && (
                <div className="mb-2 flex items-center gap-2 rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-3 dark:bg-indigo-950">
                  <p className="min-w-0 flex-1 truncate text-sm">{messageText(replyTo)}</p>
                  <button type="button" aria-label="Batalkan balasan" onClick={() => setReplyTo(null)} className={iconButton}><X className="size-4" /></button>
                </div>
              )}
              {showMedia && (
                <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
                  <label className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800" aria-label="Pilih lampiran">
                    <Paperclip className="size-5" />
                    <input ref={mediaInput} type="file" className="sr-only" aria-label="Pilih file dari perangkat" onChange={(event) => chooseMedia(event.target.files?.[0])} />
                  </label>
                  <input value={mediaUrl} onChange={(event) => { setMediaUrl(event.target.value); if (event.target.value) { setMediaFile(null); setVoiceNote(false); } }} placeholder="URL media (opsional)" aria-label="URL media" type="url" className={fieldClass + ' min-w-0 flex-1'} />
                  {mediaFile && <span className="max-w-full truncate text-xs text-zinc-600 dark:text-zinc-300">{voiceNote ? 'Voice note siap' : mediaFile.name} · {Math.max(1, Math.round(mediaFile.size / 1024))} KB</span>}
                  {mediaFile && <button type="button" aria-label="Hapus lampiran" onClick={() => { setMediaFile(null); setVoiceNote(false); if (mediaInput.current) mediaInput.current.value = ''; }} className="grid size-9 place-items-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"><X className="size-4" /></button>}
                  {mediaKind === 'audio' && mediaFile && <label className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs"><input type="checkbox" checked={voiceNote} onChange={(event) => setVoiceNote(event.target.checked)} />Kirim sebagai voice note</label>}
                </div>
              )}
              <div className="flex items-end gap-2">
                <button type="button" aria-label="Lampirkan media" aria-expanded={showMedia} onClick={() => {
                  if (showMedia) {
                    setMediaUrl(''); setMediaFile(null); setVoiceNote(false);
                    if (mediaInput.current) mediaInput.current.value = '';
                  }
                  setShowMedia(!showMedia);
                }} className={iconButton}><Paperclip className="size-5" /></button>
                <button type="button" aria-label={recording ? 'Hentikan rekaman voice note' : 'Rekam voice note'} disabled={sending} onClick={() => void toggleVoiceRecording()} className={iconButton + (recording ? ' text-red-600 animate-pulse' : '')}>{recording ? <StopCircle className="size-5" /> : <Mic className="size-5" />}</button>
                <textarea ref={composer} rows={1} value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Tulis pesan" aria-label="Tulis pesan"
                  className={fieldClass + ' max-h-32 min-h-11 min-w-0 flex-1 resize-none [field-sizing:content]'}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void sendFromComposer(); } }} />
                <button type="submit" aria-label="Kirim pesan" disabled={sending || recording || (!replyText.trim() && !mediaUrl.trim() && !mediaFile)} className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-700 text-white hover:bg-indigo-800 disabled:bg-indigo-100 disabled:text-indigo-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"><Send className="size-5" /></button>
              </div>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
