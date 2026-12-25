import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLive } from '../context/LiveContext';
import { formatDate } from '../lib/format';

export function NotificationBell() {
  const { notifications, markAllRead } = useLive();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // Tant que la liste est ouverte, tout ce qui s'y affiche est lu.
  useEffect(() => {
    if (open && unreadCount > 0) markAllRead();
  }, [open, unreadCount, markAllRead]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Notifications (${unreadCount} non lues)`}
        onClick={() => setOpen((prev) => !prev)}
        className="relative cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:border-indigo-500 hover:text-white"
      >
        <span className="sm:hidden" aria-hidden>
          🔔
        </span>
        <span className="hidden sm:inline">Notifications</span>
        {unreadCount > 0 && (
          <span className="absolute -top-2 -right-2 min-w-5 rounded-full bg-rose-600 px-1.5 text-center text-xs leading-5 font-bold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-700 bg-slate-900 shadow-lg shadow-black/40">
          {notifications.length === 0 ? (
            <p className="p-4 text-slate-400">Aucune notification.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-800 overflow-y-auto">
              {notifications.map((n) => (
                <li key={n.id} className="px-4 py-3">
                  <p className="break-words text-slate-100">{n.message}</p>
                  <div className="mt-1 flex justify-between text-xs text-slate-400">
                    <time dateTime={n.createdAt}>{formatDate(n.createdAt)}</time>
                    {n.tournamentCode && (
                      <Link
                        to={`/t/${n.tournamentCode}`}
                        onClick={() => setOpen(false)}
                        className="font-medium text-indigo-300 hover:text-white"
                      >
                        Ouvrir le salon
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
