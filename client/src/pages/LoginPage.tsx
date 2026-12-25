import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';

const inputClass =
  'rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500';

export function LoginPage() {
  const { authenticate } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isLogin = mode === 'login';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await authenticate(mode, username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4 py-12">
      <header className="text-center">
        <h1 className="text-3xl font-bold tracking-tight text-white">WTR-Tourney</h1>
        <p className="mt-2 text-sm text-slate-400">Tournois en direct, à élimination directe</p>
      </header>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
      >
        <h2 className="text-lg font-semibold text-white">
          {isLogin ? 'Se connecter' : 'Créer un compte'}
        </h2>
        <label className="flex flex-col gap-1.5 text-sm text-slate-300">
          Identifiant
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            minLength={3}
            maxLength={24}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
            required
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-slate-300">
          Mot de passe
          <input
            type="password"
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            minLength={8}
            maxLength={100}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            required
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLogin ? 'Se connecter' : 'Créer le compte'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode(isLogin ? 'register' : 'login');
            setError(null);
          }}
          className="cursor-pointer text-sm text-slate-400 hover:text-white"
        >
          {isLogin ? 'Pas encore de compte ? En créer un' : 'Déjà un compte ? Se connecter'}
        </button>
      </form>
    </main>
  );
}
