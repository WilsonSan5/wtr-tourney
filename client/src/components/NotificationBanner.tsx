import { useEffect, useState } from 'react';
import type { NotificationDTO, NotificationLevel } from '@wtr-tourney/shared';

interface NotificationBannerProps {
  notifications: NotificationDTO[];
}

function levelStyles(level: NotificationLevel): string {
  if (level === 'URGENT') {
    return 'border-rose-500/60 bg-rose-500/15 text-rose-100';
  }
  if (level === 'WARNING') {
    return 'border-amber-500/50 bg-amber-500/15 text-amber-100';
  }
  return 'border-sky-500/50 bg-sky-500/15 text-sky-100';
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

export function NotificationBanner({
  notifications,
}: NotificationBannerProps) {
  const [dismissedId, setDismissedId] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const latest = notifications[0] ?? null;

  // Réafficher automatiquement la bannière dès qu'une nouvelle notif SSE arrive
  useEffect(() => {
    if (latest && latest.id !== dismissedId) {
      setDismissedId(null);
    }
  }, [latest, dismissedId]);

  if (notifications.length === 0) return null;

  const showLatestBanner = latest !== null && latest.id !== dismissedId;

  return (
    <div className="space-y-2">
      {showLatestBanner && (
        <section
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${levelStyles(
            latest.level
          )}`}
        >
          <div className="flex items-center gap-2.5">
            <span className="rounded-md bg-black/25 px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase">
              {latest.level}
            </span>
            <span className="font-medium">{latest.message}</span>
            <span className="font-mono text-xs opacity-70">
              ({formatTime(latest.createdAt)})
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {notifications.length > 1 && (
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="cursor-pointer rounded-md bg-black/25 px-2.5 py-1 hover:bg-black/40"
              >
                Historique ({notifications.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedId(latest.id)}
              className="cursor-pointer rounded-md bg-black/25 px-2.5 py-1 hover:bg-black/40"
            >
              Fermer
            </button>
          </div>
        </section>
      )}

      {!showLatestBanner && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 text-xs text-slate-300 hover:border-sky-500 hover:text-white"
          >
            {showHistory
              ? 'Masquer les annonces'
              : `Voir les annonces admin (${notifications.length})`}
          </button>
        </div>
      )}

      {showHistory && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
          <p className="mb-2 font-semibold text-slate-300">
            Historique des annonces (flux SSE)
          </p>
          <ul className="max-h-44 space-y-1.5 overflow-y-auto">
            {notifications.map((n) => (
              <li
                key={n.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-slate-950/70 px-3 py-2 text-slate-200"
              >
                <div>
                  <span className="mr-2 font-bold text-sky-300">
                    [{n.level}]
                  </span>
                  {n.message}
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-500">
                  {formatTime(n.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
