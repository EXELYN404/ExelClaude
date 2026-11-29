/**
 * Approval payloads live inside `messages.metadata_json`, so a pending decision
 * survives a serverless restart without a dedicated table.
 */

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export type ApprovalMetadata = {
  kind: 'approval';
  tool: string;
  summary: string;
  status: ApprovalStatus;
  expiresAt: string;
  decidedAt?: string;
};

export const APPROVAL_TIMEOUT_MS = 120_000;

export function buildApprovalMetadata(tool: string, summary: string, timeoutMs = APPROVAL_TIMEOUT_MS): ApprovalMetadata {
  return {
    kind: 'approval',
    tool,
    summary,
    status: 'pending',
    expiresAt: new Date(Date.now() + timeoutMs).toISOString(),
  };
}

export function parseApprovalMetadata(raw: string | null | undefined): ApprovalMetadata | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ApprovalMetadata>;
    if (parsed?.kind !== 'approval' || typeof parsed.summary !== 'string') return null;
    if (parsed.status !== 'pending' && parsed.status !== 'approved' && parsed.status !== 'rejected' && parsed.status !== 'expired') {
      return null;
    }
    return {
      kind: 'approval',
      tool: typeof parsed.tool === 'string' ? parsed.tool : 'unknown',
      summary: parsed.summary,
      status: parsed.status,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : new Date(0).toISOString(),
      decidedAt: typeof parsed.decidedAt === 'string' ? parsed.decidedAt : undefined,
    };
  } catch {
    return null;
  }
}

/** A request is actionable only while it is pending and inside its window. */
export function isApprovalActionable(metadata: ApprovalMetadata, now = Date.now()): boolean {
  if (metadata.status !== 'pending') return false;
  const expiresAt = Date.parse(metadata.expiresAt);
  return Number.isFinite(expiresAt) && now < expiresAt;
}

export function describeApproval(tool: string, target: string): string {
  const label: Record<string, string> = {
    delete_file: 'Menghapus file',
    run_command: 'Menjalankan perintah',
  };
  return `${label[tool] ?? tool}: ${target}`;
}
