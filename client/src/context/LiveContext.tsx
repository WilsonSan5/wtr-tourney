import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  DashboardDTO,
  LiveStreamEvents,
  NewsDTO,
  UserNotificationDTO,
} from '@wtr-tourney/shared';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';

const RETRY_DELAY_MS = 3000;
const TOAST_DURATION_MS = 6000;

export interface Toast {
  key: string;
  kind: 'news' | 'notification';
  text: string;
  tournamentCode: string | null;
}

interface LiveContextValue {
  connected: boolean;
  news: NewsDTO[];
  notifications: UserNotificationDTO[];
  dashboard: DashboardDTO | null;
  toasts: Toast[];
  dismissToast: (key: string) => void;
  markAllRead: () => void;
}

const LiveContext = createContext<LiveContextValue | null>(null);

/** Fusionne sans doublon, du plus récent au plus ancien. */
function merge<T extends { id: number }>(current: T[], incoming: T[]): T[] {
  const byId = new Map([...current, ...incoming].map((item) => [item.id, item]));
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

/**
 * Flux SSE du site, ouvert une seule fois au-dessus des routes : il survit aux
 * changements de page, donc les notifications arrivent partout.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { refresh } = useAuth();
  const [connected, setConnected] = useState(false);
  const [news, setNews] = useState<NewsDTO[]>([]);
  const [notifications, setNotifications] = useState<UserNotificationDTO[]>([]);
  const [dashboard, setDashboard] = useState<DashboardDTO | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismissToast = useCallback((key: string) => {
    setToasts((prev) => prev.filter((t) => t.key !== key));
  }, []);

  useEffect(() => {
    let source: EventSource;
    let retryTimer: number | undefined;

    const showToast = (toast: Toast) => {
      setToasts((prev) => [...prev.filter((t) => t.key !== toast.key), toast]);
      window.setTimeout(() => dismissToast(toast.key), TOAST_DURATION_MS);
    };

    const open = () => {
      source = new EventSource('/api/stream');

      const on = <E extends keyof LiveStreamEvents>(
        event: E,
        handler: (data: LiveStreamEvents[E]) => void
      ) =>
        source.addEventListener(event, (e) =>
          handler(JSON.parse((e as MessageEvent<string>).data) as LiveStreamEvents[E])
        );

      on('init', (data) => {
        setNews((prev) => merge(prev, data.news));
        setNotifications((prev) => merge(prev, data.notifications));
      });
      on('news', (item) => {
        setNews((prev) => merge(prev, [item]));
        showToast({
          key: `news-${item.id}`,
          kind: 'news',
          text: item.title,
          tournamentCode: null,
        });
      });
      on('notification', (item) => {
        setNotifications((prev) => merge(prev, [item]));
        showToast({
          key: `notification-${item.id}`,
          kind: 'notification',
          text: item.message,
          tournamentCode: item.tournamentCode,
        });
      });
      on('dashboard', setDashboard);

      source.onopen = () => setConnected(true);
      source.onerror = () => {
        setConnected(false);
        // Coupure réseau : EventSource se reconnecte seul. Mais il abandonne
        // (CLOSED) si le serveur répond par une erreur : session expirée, ou
        // serveur en cours de redémarrage derrière le proxy.
        if (source.readyState === EventSource.CLOSED) {
          retryTimer = window.setTimeout(() => {
            void refresh().catch(() => undefined);
            open();
          }, RETRY_DELAY_MS);
        }
      };
    };

    open();
    return () => {
      window.clearTimeout(retryTimer);
      source.close();
    };
  }, [dismissToast, refresh]);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    api('/notifications/read', {}).catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({ connected, news, notifications, dashboard, toasts, dismissToast, markAllRead }),
    [connected, news, notifications, dashboard, toasts, dismissToast, markAllRead]
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveContextValue {
  const value = useContext(LiveContext);
  if (!value) throw new Error('useLive doit être utilisé dans <LiveProvider>.');
  return value;
}
