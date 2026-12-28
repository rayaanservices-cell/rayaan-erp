import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AuthUser } from "@workspace/api-client-react";

export interface OnlineUser {
  id: number;
  username: string;
  name: string;
  role: string;
  connections: number;
  connectedAt: string;
}

interface ChangeEventPayload {
  entity: string;
  label: string;
  action: "created" | "updated" | "deleted" | "changed";
  method: string;
  path: string;
  queryKeys: string[];
  actorId: number | null;
  actorName: string;
  actorRole: string | null;
  timestamp: string;
}

interface PresencePayload {
  users: OnlineUser[];
  count: number;
  timestamp: string;
}

function keyMatchesPrefix(firstKey: unknown, prefix: string): boolean {
  if (typeof firstKey !== "string") return false;
  return firstKey === prefix || firstKey.startsWith(`${prefix}/`);
}

export function useRealtimeSync(currentUser: AuthUser | null) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const lastToastAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!currentUser) return;

    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelayMs = 1500;

    const connect = () => {
      if (closed) return;
      source = new EventSource("/api/events", { withCredentials: true });

      source.addEventListener("connected", () => {
        setConnected(true);
        retryDelayMs = 1500;
      });

      source.addEventListener("presence", (raw) => {
        try {
          const data = JSON.parse((raw as MessageEvent).data) as PresencePayload;
          setOnlineUsers(data.users ?? []);
        } catch {
          // ignore malformed payload
        }
      });

      source.addEventListener("change", (raw) => {
        try {
          const event = JSON.parse((raw as MessageEvent).data) as ChangeEventPayload;
          const prefixes = Array.isArray(event.queryKeys) ? event.queryKeys : [];

          if (prefixes.length > 0) {
            void queryClient.invalidateQueries({
              predicate: (query) => {
                const firstKey = query.queryKey[0];
                return prefixes.some((prefix) => keyMatchesPrefix(firstKey, prefix));
              },
            });
          }

          // Only show toast notifications for updates made by teammates
          if (event.actorId !== null && event.actorId !== currentUser.id) {
            const now = Date.now();
            const toastKey = `${event.actorId}:${event.entity}`;
            const last = lastToastAtRef.current[toastKey] ?? 0;
            if (now - last > 3000) {
              lastToastAtRef.current[toastKey] = now;
              toast.info(`${event.actorName} ${event.action} ${event.label}`, {
                duration: 2800,
              });
            }
          }
        } catch {
          // ignore malformed payload
        }
      });

      source.onerror = () => {
        setConnected(false);
        source?.close();
        if (!closed) {
          retryTimer = setTimeout(() => {
            retryDelayMs = Math.min(retryDelayMs * 1.5, 10_000);
            connect();
          }, retryDelayMs);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      setConnected(false);
      if (retryTimer) clearTimeout(retryTimer);
      source?.close();
    };
  }, [currentUser?.id, queryClient]);

  return { connected, onlineUsers };
}
