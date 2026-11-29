import { describe, expect, it } from 'vitest';
import {
  buildApprovalMetadata,
  describeApproval,
  isApprovalActionable,
  parseApprovalMetadata,
} from '@/lib/chat/approvals';

describe('approval metadata', () => {
  it('starts pending inside its window', () => {
    const metadata = buildApprovalMetadata('delete_file', 'Menghapus file: app/page.tsx', 60_000);
    expect(metadata.status).toBe('pending');
    expect(isApprovalActionable(metadata)).toBe(true);
  });

  it('is no longer actionable after the window closes', () => {
    const metadata = buildApprovalMetadata('delete_file', 'x', 1_000);
    expect(isApprovalActionable(metadata, Date.now() + 5_000)).toBe(false);
  });

  it('is not actionable once decided', () => {
    const metadata = { ...buildApprovalMetadata('delete_file', 'x'), status: 'approved' as const };
    expect(isApprovalActionable(metadata)).toBe(false);
  });

  it('survives a JSON round trip and rejects foreign payloads', () => {
    const metadata = buildApprovalMetadata('delete_file', 'x');
    expect(parseApprovalMetadata(JSON.stringify(metadata))).toEqual(metadata);
    expect(parseApprovalMetadata('{"toolName":"read_file"}')).toBeNull();
    expect(parseApprovalMetadata('not json')).toBeNull();
    expect(parseApprovalMetadata(null)).toBeNull();
  });

  it('describes destructive tools in the user language', () => {
    expect(describeApproval('delete_file', 'a.ts')).toBe('Menghapus file: a.ts');
    expect(describeApproval('run_command', 'rm -rf x')).toBe('Menjalankan perintah: rm -rf x');
    expect(describeApproval('other_tool', 'y')).toBe('other_tool: y');
  });
});
