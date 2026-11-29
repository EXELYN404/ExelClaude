/**
 * Realtime transport for Vercel: Server-Sent Events only.
 */
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, RealtimeEvent, RealtimeStatus } from '@/types';

interface RealtimeOptions {
  projectId: string;
  onMessage?: (message: ChatMessage) => void;
  onStatus?: (status: string, data?: RealtimeStatus | Record<string, unknown>, requestId?: string) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: Error) => void;
}

const RECONNECT_DELAY_MS = 2_000;

export function useRealtimeStream({
  projectId,
  onMessage,
  onStatus,
  onConnect,
  onDisconnect,
  onError,
}: RealtimeOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const handlersRef = useRef({ onMessage, onStatus, onConnect, onDisconnect, onError });

  useEffect(() => {
    handlersRef.current = { onMessage, onStatus, onConnect, onDisconnect, onError };
  }, [onMessage, onStatus, onConnect, onDisconnect, onError]);

  useEffect(() => {
    if (!projectId) return;

    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setIsConnecting(true);

      source = new EventSource(`/api/chat/${projectId}/stream`);

      source.onopen = () => {
        if (disposed) return;
        setIsConnected(true);
        setIsConnecting(false);
        handlersRef.current.onConnect?.();
      };

      source.onmessage = (event) => {
        if (!event.data) return;
        let envelope: RealtimeEvent;
        try {
          envelope = JSON.parse(event.data) as RealtimeEvent;
        } catch {
          return;
        }

        switch (envelope.type) {
          case 'message':
            if (envelope.data) {
              handlersRef.current.onMessage?.(envelope.data as ChatMessage);
            }
            break;
          case 'heartbeat':
            break;
          case 'connected':
            handlersRef.current.onStatus?.('connected', envelope.data as unknown as Record<string, unknown>);
            break;
          case 'error':
            handlersRef.current.onStatus?.('error', {
              status: 'error',
              message: envelope.error ?? 'Realtime error',
            });
            break;
          default:
            handlersRef.current.onStatus?.(
              envelope.type,
              envelope.data as unknown as Record<string, unknown> | undefined,
            );
            break;
        }
      };

      source.onerror = () => {
        if (disposed) return;
        setIsConnected(false);
        setIsConnecting(true);
        source?.close();
        source = null;
        handlersRef.current.onError?.(new Error('SSE connection lost'));
        reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      source?.close();
      setIsConnected(false);
      handlersRef.current.onDisconnect?.();
    };
  }, [projectId]);

  return { isConnected, isConnecting };
}
