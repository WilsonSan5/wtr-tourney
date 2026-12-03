import { Navigate, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { TournamentPage } from './pages/TournamentPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/t/:code" element={<TournamentPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
