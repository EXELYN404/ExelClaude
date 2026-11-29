import 'server-only';

import { prisma } from '@/lib/db/client';
import type { RealtimeEvent } from '@/types';

const EVENT_RETENTION_MS = 2 * 60 * 60 * 1000;

/**
 * Realtime fan-out for serverless: events are appended to Postgres and the SSE
 * route tails the table. Nothing is kept in process memory, so an act request
 * and the listening SSE request can run on different lambda instances.
 */
export async function publishRealtimeEvent(projectId: string, event: RealtimeEvent): Promise<void> {
  await prisma.realtimeEvent.create({
    data: {
      projectId,
      type: event.type,
      payload: JSON.stringify(event),
    },
  });

  if (Math.random() < 0.02) {
    await prisma.realtimeEvent
      .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - EVENT_RETENTION_MS) } } })
      .catch(() => undefined);
  }
}

export async function tailRealtimeEvents(
  projectId: string,
  cursor: bigint,
  limit = 100,
): Promise<{ events: Array<{ id: bigint; payload: string }>; cursor: bigint }> {
  const rows = await prisma.realtimeEvent.findMany({
    where: { projectId, id: { gt: cursor } },
    orderBy: { id: 'asc' },
    take: limit,
    select: { id: true, payload: true },
  });

  const nextCursor = rows.length > 0 ? rows[rows.length - 1].id : cursor;
  return { events: rows, cursor: nextCursor };
}

export async function latestRealtimeCursor(projectId: string, lookback = 25): Promise<bigint> {
  const rows = await prisma.realtimeEvent.findMany({
    where: { projectId },
    orderBy: { id: 'desc' },
    take: lookback,
    select: { id: true },
  });
  if (rows.length === 0) return BigInt(0);
  return rows[rows.length - 1].id - BigInt(1);
}

class RealtimePublisher {
  publish(projectId: string, event: RealtimeEvent): void {
    void publishRealtimeEvent(projectId, event).catch((error) => {
      console.error('[Realtime] Failed to publish event:', error);
    });
  }
}

export const streamManager = new RealtimePublisher();
