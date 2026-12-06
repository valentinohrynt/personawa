import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

const visualKinds = ['image', 'sticker', 'video', 'video_note', 'audio', 'media'];

export function isChatMedia(kind: string): boolean {
  return visualKinds.includes(kind) || kind === 'document';
}

export function chatMediaUrl(chatJid: string, messageId: string): string {
  return `/api/gowa/messages/${encodeURIComponent(messageId)}/download?phone=${encodeURIComponent(chatJid)}`;
}

export function ChatMedia({ chatJid, messageId, kind }: { chatJid: string; messageId: string; kind: string }) {
  const originalUrl = chatMediaUrl(chatJid, messageId);
  const inlineUrl = `${originalUrl}&inline=1`;
  const container = useRef<HTMLDivElement>(null);
  const [resolved, setResolved] = useState<{ url: string; type: string }>();
  const [failed, setFailed] = useState(false);

  // Older imports saved the broad kind "media". Let the server identify the
  // file when that message scrolls into view, and reuse the same bytes to play it.
  useEffect(() => {
    if (kind !== 'media' || !container.current) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void (async () => {
        const response = await fetch(inlineUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('Media unavailable');
        const type = response.headers.get('content-type') ?? '';
        if (!/^(image|audio|video)\//.test(type)) {
          await response.body?.cancel();
          setResolved({ url: originalUrl, type: 'document' });
          return;
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setResolved({ url: objectUrl, type });
      })().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, { rootMargin: '120px' });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [inlineUrl, kind, originalUrl]);

  const type = resolved?.type.split('/')[0] ?? (kind === 'sticker' ? 'image' : kind === 'video_note' ? 'video' : kind);
  const src = resolved?.url ?? inlineUrl;
  const download = <a href={originalUrl} className="inline-flex items-center gap-2 rounded-md px-1 py-2 text-xs underline"><Download className="size-4" /> Unduh lampiran</a>;
  return (
    <div ref={container}>
      {failed ? <p className="text-xs">Pratinjau belum tersedia. {download}</p>
        : type === 'image' ? <img src={src} loading="lazy" alt={kind === 'sticker' ? 'Stiker WhatsApp' : 'Foto WhatsApp'} onError={() => setFailed(true)}
            className={kind === 'sticker' ? 'size-36 object-contain' : 'max-h-80 max-w-full rounded-lg object-contain'} />
        : type === 'video' ? <video controls playsInline preload="none" src={src} onError={() => setFailed(true)} className="max-h-80 w-full max-w-[24rem] rounded-lg" />
        : type === 'audio' ? <audio controls preload="none" aria-label="Pesan suara WhatsApp" src={src} onError={() => setFailed(true)} className="block w-64 max-w-full" />
        : type === 'document' ? download : <p className="min-h-12 py-2 text-xs">Memuat lampiran…</p>}
    </div>
  );
}
