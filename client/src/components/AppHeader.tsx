import { Link, NavLink } from 'react-router-dom';
import type { UserDTO } from '@wtr-tourney/shared';
import { useAuth } from '../context/AuthContext';
import { useLive } from '../context/LiveContext';
import { NotificationBell } from './NotificationBell';

/** Barre présente sur toutes les pages. */
export function AppHeader({ user }: { user: UserDTO }) {
  const { logout } = useAuth();
  const { connected } = useLive();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 text-sm">
        <div className="flex items-center gap-5">
          <Link to="/" className="font-bold text-white">
            WTR-Tourney
          </Link>
          {user.role === 'ADMIN' && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                isActive ? 'font-medium text-white' : 'text-slate-400 hover:text-white'
              }
            >
              Tableau de bord
            </NavLink>
          )}
        </div>

        <div className="flex items-center gap-3">
          {!connected && (
            <span role="status" className="text-amber-300">
              Reconnexion…
            </span>
          )}
          <NotificationBell />
          <span className="hidden text-slate-300 sm:inline">
            {user.username}
            {user.role === 'ADMIN' && ' (admin)'}
          </span>
          <button
            type="button"
            onClick={() => void logout()}
            className="cursor-pointer text-slate-400 hover:text-white"
          >
            Déconnexion
          </button>
        </div>
      </div>
    </header>
  );
}
