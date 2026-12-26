import { useEffect, useRef, useState } from 'react';
import type { NotificationDTO } from '@wtr-tourney/shared';

const RETRY_DELAY_MS = 3000;

export function useNotificationStream(tournamentCode?: string) {
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [isConnected, setIsConnected] = useState(false);

  // Dernière notification affichée : le serveur renvoie celles d'après.
  const lastIdRef = useRef(0);
  lastIdRef.current = Math.max(0, ...notifications.map((n) => n.id));

  useEffect(() => {
    if (!tournamentCode) return;

    let source: EventSource;
    let retryTimer: number | undefined;

    const handleNotification = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as NotificationDTO;
        setNotifications((prev) =>
          prev.some((n) => n.id === parsed.id) ? prev : [parsed, ...prev]
        );
      } catch (err) {
        console.error('[SSE] Notification invalide:', err);
      }
    };

    const open = () => {
      const code = encodeURIComponent(tournamentCode.toUpperCase());
      source = new EventSource(
        `/api/tournaments/${code}/notifications/stream?lastEventId=${lastIdRef.current}`
      );
      source.addEventListener('notification', handleNotification);
      source.onopen = () => setIsConnected(true);
      source.onerror = () => {
        setIsConnected(false);
        // Coupure réseau : EventSource se reconnecte seul. Mais il abandonne
        // (CLOSED) si le serveur répond par une erreur, par exemple pendant
        // un redémarrage : on rouvre alors le flux nous-mêmes.
        if (source.readyState === EventSource.CLOSED) {
          retryTimer = window.setTimeout(open, RETRY_DELAY_MS);
        }
      };
    };

    open();
    return () => {
      window.clearTimeout(retryTimer);
      source.close();
      setIsConnected(false);
    };
  }, [tournamentCode]);

  return { notifications, setNotifications, isConnected };
}
