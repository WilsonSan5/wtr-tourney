import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import type { UserDTO } from '@wtr-tourney/shared';
import { AppHeader } from './components/AppHeader';
import { Toasts } from './components/Toasts';
import { useAuth } from './context/AuthContext';
import { LiveProvider } from './context/LiveContext';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { TournamentPage } from './pages/TournamentPage';

/** `key` : passer d'un salon à un autre (lien d'une notification) repart de zéro. */
function TournamentRoute({ user }: { user: UserDTO }) {
  const { code } = useParams();
  return <TournamentPage key={code} user={user} />;
}

export function App() {
  const { user } = useAuth();

  if (user === undefined) return null; // vérification de la session en cours
  if (user === null) return <LoginPage />;

  // `key` : changer de compte repart d'un état vide.
  return (
    <LiveProvider key={user.id}>
      <AppHeader user={user} />
      <Routes>
        <Route path="/" element={<HomePage user={user} />} />
        <Route path="/t/:code" element={<TournamentRoute user={user} />} />
        {user.role === 'ADMIN' && <Route path="/admin" element={<DashboardPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
    </LiveProvider>
  );
}
