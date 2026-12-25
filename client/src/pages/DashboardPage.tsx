import { Link } from 'react-router-dom';
import type { TournamentStatus } from '@wtr-tourney/shared';
import { NewsFeed } from '../components/NewsFeed';
import { PublishNewsForm } from '../components/PublishNewsForm';
import { useLive } from '../context/LiveContext';
import { formatDate } from '../lib/format';

const STATUS_LABELS: Record<TournamentStatus, string> = {
  WAITING: 'En attente',
  IN_PROGRESS: 'En cours',
  FINISHED: 'Terminé',
};

/** Tableau de bord admin : chaque changement d'activité est poussé en SSE. */
export function DashboardPage() {
  const { dashboard } = useLive();

  if (!dashboard) {
    return <main className="p-10 text-center text-slate-400">Chargement du tableau de bord…</main>;
  }

  const { rooms } = dashboard;
  const stats = [
    { label: 'Utilisateurs connectés', value: dashboard.connectedUsers },
    { label: 'Comptes inscrits', value: dashboard.registeredUsers },
    { label: 'Tournois en cours', value: rooms.filter((r) => r.status === 'IN_PROGRESS').length },
    { label: 'Contestations à traiter', value: rooms.reduce((n, r) => n + r.disputedMatches, 0) },
  ];

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6">
      <h1 className="text-2xl font-bold text-white">Tableau de bord</h1>

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex flex-col-reverse justify-end rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
          >
            <dt className="text-sm text-slate-400">{stat.label}</dt>
            <dd className="text-3xl font-bold text-white tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h2 className="text-lg font-semibold text-white">Activité des salons</h2>
        {rooms.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Aucun salon pour le moment.</p>
        ) : (
          <div className="mt-3 max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Salon</th>
                  <th className="py-2 pr-4 font-medium">Statut</th>
                  <th className="py-2 pr-4 text-right font-medium">En ligne</th>
                  <th className="py-2 pr-4 text-right font-medium">Joueurs</th>
                  <th className="py-2 pr-4 text-right font-medium">Duels ouverts</th>
                  <th className="py-2 pr-4 text-right font-medium">Contestés</th>
                  <th className="py-2 pr-4 text-right font-medium">Messages</th>
                  <th className="py-2 text-right font-medium">Dernier message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-200 tabular-nums">
                {rooms.map((room) => (
                  <tr key={room.code}>
                    <td className="py-2.5 pr-4">
                      <Link
                        to={`/t/${room.code}`}
                        className="font-medium text-white hover:text-indigo-300"
                      >
                        {room.name}
                      </Link>{' '}
                      <span className="font-mono text-xs text-slate-400">{room.code}</span>
                    </td>
                    <td className="py-2.5 pr-4">{STATUS_LABELS[room.status]}</td>
                    <td className="py-2.5 pr-4 text-right">{room.onlineCount}</td>
                    <td className="py-2.5 pr-4 text-right">
                      {room.playerCount}/{room.maxPlayers}
                    </td>
                    <td className="py-2.5 pr-4 text-right">{room.openMatches}</td>
                    <td
                      className={`py-2.5 pr-4 text-right ${
                        room.disputedMatches > 0 ? 'font-bold text-rose-300' : ''
                      }`}
                    >
                      {room.disputedMatches}
                    </td>
                    <td className="py-2.5 pr-4 text-right">{room.messageCount}</td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {room.lastMessageAt ? formatDate(room.lastMessageAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <PublishNewsForm />
        <NewsFeed />
      </div>
    </main>
  );
}
