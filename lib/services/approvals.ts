import 'server-only';

import { prisma } from '@/lib/db/client';
import { createMessage } from './message';
import {
  APPROVAL_TIMEOUT_MS,
  buildApprovalMetadata,
  isApprovalActionable,
  parseApprovalMetadata,
  type ApprovalMetadata,
  type ApprovalStatus,
} from '@/lib/chat/approvals';

const POLL_INTERVAL_MS = 2_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PendingApproval {
  id: string;
  tool: string;
  summary: string;
  expiresAt: string;
  createdAt: string;
}

async function readApproval(approvalId: string): Promise<ApprovalMetadata | null> {
  const row = await prisma.message.findUnique({
    where: { id: approvalId },
    select: { metadataJson: true },
  });
  return parseApprovalMetadata(row?.metadataJson);
}

async function writeStatus(approvalId: string, metadata: ApprovalMetadata, status: ApprovalStatus) {
  const next: ApprovalMetadata = { ...metadata, status, decidedAt: new Date().toISOString() };
  await prisma.message.update({
    where: { id: approvalId },
    data: { metadataJson: JSON.stringify(next) },
  });
  return next;
}

/**
 * Blocks the agent turn until the user answers or the window closes. The agent
 * runs inside the act route (max 300s), so the default window is two minutes.
 */
export async function requestApproval(options: {
  projectId: string;
  requestId?: string | null;
  tool: string;
  summary: string;
  timeoutMs?: number;
}): Promise<ApprovalStatus> {
  const timeoutMs = options.timeoutMs ?? APPROVAL_TIMEOUT_MS;
  const metadata = buildApprovalMetadata(options.tool, options.summary, timeoutMs);

  const message = await createMessage({
    projectId: options.projectId,
    role: 'system',
    messageType: 'approval',
    content: options.summary,
    metadata,
    requestId: options.requestId ?? undefined,
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const current = await readApproval(message.id);
    if (!current) return 'expired';
    if (current.status === 'approved' || current.status === 'rejected') return current.status;
  }

  const latest = await readApproval(message.id);
  if (latest && latest.status === 'pending') await writeStatus(message.id, latest, 'expired');
  return latest?.status === 'approved' || latest?.status === 'rejected' ? latest.status : 'expired';
}

export async function decideApproval(
  projectId: string,
  approvalId: string,
  decision: 'approve' | 'reject',
): Promise<ApprovalMetadata | null> {
  const row = await prisma.message.findFirst({
    where: { id: approvalId, projectId, messageType: 'approval' },
    select: { metadataJson: true },
  });
  const metadata = parseApprovalMetadata(row?.metadataJson);
  if (!metadata) return null;
  if (!isApprovalActionable(metadata)) return metadata;
  return writeStatus(approvalId, metadata, decision === 'approve' ? 'approved' : 'rejected');
}

export async function listPendingApprovals(projectId: string): Promise<PendingApproval[]> {
  const rows = await prisma.message.findMany({
    where: {
      projectId,
      messageType: 'approval',
      createdAt: { gt: new Date(Date.now() - 15 * 60 * 1000) },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { id: true, metadataJson: true, createdAt: true },
  });

  return rows
    .map((row) => {
      const metadata = parseApprovalMetadata(row.metadataJson);
      if (!metadata || !isApprovalActionable(metadata)) return null;
      return {
        id: row.id,
        tool: metadata.tool,
        summary: metadata.summary,
        expiresAt: metadata.expiresAt,
        createdAt: row.createdAt.toISOString(),
      };
    })
    .filter((item): item is PendingApproval => item !== null);
}
