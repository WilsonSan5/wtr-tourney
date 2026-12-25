import { Link } from 'react-router-dom';
import { useLive } from '../context/LiveContext';

/** Alertes temporaires, affichées par-dessus n'importe quelle page. */
export function Toasts() {
  const { toasts, dismissToast } = useLive();

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.key}
          className="pointer-events-auto flex items-start justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100 shadow-lg shadow-black/40"
        >
          <div className="min-w-0">
            <p className="font-semibold text-white">
              {toast.kind === 'news' ? 'Nouvelle actualité' : 'Notification'}
            </p>
            <p className="mt-0.5 break-words">{toast.text}</p>
            {toast.tournamentCode && (
              <Link
                to={`/t/${toast.tournamentCode}`}
                onClick={() => dismissToast(toast.key)}
                className="mt-1 inline-block font-medium text-indigo-300 hover:text-white"
              >
                Ouvrir le salon
              </Link>
            )}
          </div>
          <button
            type="button"
            aria-label="Fermer"
            onClick={() => dismissToast(toast.key)}
            className="cursor-pointer text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
