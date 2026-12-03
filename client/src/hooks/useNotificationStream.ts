import { useEffect, useState } from 'react';
import type { NotificationDTO } from '@wtr-tourney/shared';

export function useNotificationStream(tournamentCode?: string) {
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!tournamentCode) return;

    const url = `/api/tournaments/${encodeURIComponent(tournamentCode.toUpperCase())}/notifications/stream`;
    const eventSource = new EventSource(url);

    eventSource.onopen = () => {
      setIsConnected(true);
    };

    eventSource.onerror = () => {
      setIsConnected(false);
    };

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

    eventSource.addEventListener('notification', handleNotification as EventListener);

    return () => {
      eventSource.removeEventListener(
        'notification',
        handleNotification as EventListener
      );
      eventSource.close();
      setIsConnected(false);
    };
  }, [tournamentCode]);

  return { notifications, setNotifications, isConnected };
}
