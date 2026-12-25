import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';

const inputClass =
  'rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500';

export function PublishNewsForm() {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setStatus(null);
    setSending(true);
    try {
      await api('/news', { title, content });
      setTitle('');
      setContent('');
      setStatus({ ok: true, text: 'Actualité publiée.' });
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Publication impossible.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
    >
      <div>
        <h2 className="text-lg font-semibold text-white">Publier une actualité</h2>
        <p className="mt-1 text-sm text-slate-400">Reçue en direct par tous les utilisateurs.</p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm text-slate-300">
        Titre
        <input
          type="text"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={inputClass}
          required
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-slate-300">
        Contenu
        <textarea
          rows={3}
          maxLength={1000}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className={inputClass}
          required
        />
      </label>
      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={sending}
          className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Publier
        </button>
        {status && (
          <p role="status" className={`text-sm ${status.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
            {status.text}
          </p>
        )}
      </div>
    </form>
  );
}
