import { useLive } from '../context/LiveContext';
import { formatDate } from '../lib/format';

/** Fil d'actualités : mis à jour en direct par le flux SSE. */
export function NewsFeed() {
  const { news } = useLive();

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
      <h2 className="text-lg font-semibold text-white">Actualités</h2>
      {news.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">Aucune actualité pour le moment.</p>
      ) : (
        <ul className="mt-2 max-h-96 divide-y divide-slate-800 overflow-y-auto">
          {news.map((item) => (
            <li key={item.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold break-words text-white">{item.title}</h3>
                <time dateTime={item.createdAt} className="shrink-0 text-xs text-slate-400">
                  {formatDate(item.createdAt)}
                </time>
              </div>
              <p className="mt-1 text-sm break-words whitespace-pre-line text-slate-300">
                {item.content}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
