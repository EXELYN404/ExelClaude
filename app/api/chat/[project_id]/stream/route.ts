/**
 * Server-Sent Events stream.
 * Events are read from Postgres so the producer (act route) and this consumer
 * can run in different serverless invocations. EventSource reconnects
 * automatically when the platform closes a long-lived response.
 */

import { NextRequest } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { latestRealtimeCursor, tailRealtimeEvents } from '@/lib/services/stream';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

const POLL_INTERVAL_MS = 1_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { project_id } = await params;
  await requireProjectAccess(project_id);

  const encoder = new TextEncoder();
  const lastEventId = request.headers.get('last-event-id');
  let cursor =
    lastEventId && /^\d+$/.test(lastEventId)
      ? BigInt(lastEventId)
      : await latestRealtimeCursor(project_id);

  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      let lastHeartbeat = Date.now();

      const send = (payload: string) => {
        if (closed) return;
        controller.enqueue(encoder.encode(payload));
      };

      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Already closed by the runtime.
        }
      };

      request.signal.addEventListener('abort', close);

      send(
        `data: ${JSON.stringify({
          type: 'connected',
          data: {
            projectId: project_id,
            timestamp: new Date().toISOString(),
            transport: 'sse',
          },
        })}\n\n`,
      );

      while (!closed) {
        try {
          const { events, cursor: nextCursor } = await tailRealtimeEvents(project_id, cursor);
          cursor = nextCursor;
          for (const event of events) {
            send(`id: ${event.id}\ndata: ${event.payload}\n\n`);
          }

          if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
            lastHeartbeat = Date.now();
            send(
              `data: ${JSON.stringify({
                type: 'heartbeat',
                data: { timestamp: new Date().toISOString() },
              })}\n\n`,
            );
          }
        } catch (error) {
          console.error('[SSE] Failed to read realtime events:', error);
          send(
            `data: ${JSON.stringify({
              type: 'error',
              error: 'Realtime stream interrupted',
            })}\n\n`,
          );
          break;
        }

        await sleep(POLL_INTERVAL_MS);
      }

      close();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
