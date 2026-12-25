import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessageDTO } from '@wtr-tourney/shared';

interface GlobalChatProps {
  messages: ChatMessageDTO[];
  selfId: string;
  onSendMessage: (content: string, onSuccess: () => void) => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function GlobalChat({
  messages,
  selfId,
  onSendMessage,
}: GlobalChatProps) {
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Défile dans la liste seulement : scrollIntoView déplaçait toute la page.
    const list = listRef.current;
    list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || sending) return;

    setSending(true);
    onSendMessage(trimmed, () => {
      setContent('');
      setSending(false);
    });
    // Sécurité si erreur (l'ack peut échouer sans appeler onSuccess)
    window.setTimeout(() => setSending(false), 600);
  };

  return (
    <aside className="flex h-[540px] flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4 lg:sticky lg:top-20 lg:h-[calc(100vh-11rem)]">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h2 className="text-base font-semibold text-white">Chat global</h2>
        <span className="text-xs text-slate-400">
          {messages.length} message{messages.length > 1 ? 's' : ''}
        </span>
      </div>

      <div
        ref={listRef}
        className="mt-3 flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1 text-sm"
      >
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Aucun message pour le moment. Dites bonjour au salon !
          </p>
        ) : (
          messages.map((msg) => {
            if (msg.senderRole === 'SYSTEM') {
              return (
                <div
                  key={msg.id}
                  className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-1.5 text-center text-xs italic text-slate-400"
                >
                  {msg.content}
                </div>
              );
            }

            const isMine = msg.senderId === selfId;
            return (
              <div
                key={msg.id}
                className={`rounded-xl border px-3 py-2 ${
                  msg.senderRole === 'ADMIN'
                    ? 'border-amber-500/30 bg-amber-500/10'
                    : isMine
                      ? 'border-indigo-500/30 bg-indigo-500/10'
                      : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-semibold ${
                        msg.senderRole === 'ADMIN'
                          ? 'text-amber-300'
                          : isMine
                            ? 'text-indigo-300'
                            : 'text-slate-200'
                      }`}
                    >
                      {msg.senderName}
                    </span>
                    {msg.senderRole === 'ADMIN' && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 uppercase">
                        Admin
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">
                    {formatTime(msg.createdAt)}
                  </span>
                </div>
                <p className="mt-1 break-words text-xs leading-relaxed text-slate-100">
                  {msg.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2 pt-2">
        <input
          type="text"
          maxLength={500}
          placeholder="Écrire un message…"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={!content.trim() || sending}
          className="cursor-pointer rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Envoyer
        </button>
      </form>
    </aside>
  );
}
