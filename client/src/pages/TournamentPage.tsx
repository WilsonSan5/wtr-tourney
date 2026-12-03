import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { socket } from '../lib/socket';
import { useNotificationStream } from '../hooks/useNotificationStream';

export function TournamentPage() {
  const { code } = useParams<{ code: string }>();
  const [wsConnected, setWsConnected] = useState(socket.connected);
  const { notifications, isConnected: sseConnected } =
    useNotificationStream(code);

  useEffect(() => {
    const onConnect = () => setWsConnected(true);
    const onDisconnect = () => setWsConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.disconnect();
    };
  }, [code]);

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <Link to="/" className="text-xs text-slate-400 hover:text-white">
            &larr; Retour à l&apos;accueil
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-white">
            Salon {code?.toUpperCase()}
          </h1>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              wsConnected
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            WebSocket : {wsConnected ? 'Connecté' : 'Déconnecté'}
          </span>
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              sseConnected
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            SSE Notifs : {sseConnected ? 'Actif' : 'En attente'}
          </span>
        </div>
      </header>

      {notifications.length > 0 && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <strong className="mr-2">[{notifications[0].level}]</strong>
          {notifications[0].message}
        </section>
      )}

      <div className="grid flex-1 gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
          <h2 className="text-base font-semibold text-white">
            Lobby &amp; Arbre (16 joueurs max)
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Squelette initialisé. Prêt pour l&apos;implémentation du lobby, du
            bracket et des duels.
          </p>
        </section>

        <aside className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-base font-semibold text-white">Chat global</h2>
          <p className="mt-2 text-sm text-slate-400">
            Prêt pour les événements WebSocket <code>chat:send</code> /{' '}
            <code>chat:message</code>.
          </p>
        </aside>
      </div>
    </main>
  );
}
