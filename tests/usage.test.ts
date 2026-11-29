import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildUsageRow } from '@/lib/usage/record';
import { MAX_RANGE_DAYS, normalizeRange, resolveRangeParams } from '@/lib/usage/range';

const ROOT = new URL('..', import.meta.url).pathname;

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.next', '.next-prod', '.git', 'data'].includes(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|prisma|sql|json|example)$/.test(entry)) files.push(full);
  }
  return files;
}

describe('daily quota removal', () => {
  const sources = walk(ROOT).filter(
    (file) => !file.includes('tests/') && !file.includes('prisma/migrations/20260101000002'),
  );

  it('no longer ships the 230k daily limit constant or enforcement', () => {
    const offenders = sources.filter((file) => {
      const content = readFileSync(file, 'utf8');
      return (
        /DAILY_TOKEN_LIMIT/.test(content) ||
        /assertQuota/.test(content) ||
        /230[_,]?000/.test(content)
      );
    });
    expect(offenders).toEqual([]);
  });

  it('keeps the schema free of the quota column', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    expect(schema).not.toMatch(/quota_tokens|quotaTokens/);
  });

  it('still records usage tokens for the dashboard', () => {
    const usage = readFileSync(join(ROOT, 'lib/services/usage.ts'), 'utf8');
    expect(usage).toContain('recordUsageEvent');
    expect(usage).toContain('getUsageSummary');
  });
});

describe('buildUsageRow', () => {
  it('stores the model that actually served the request', () => {
    const row = buildUsageRow(
      {
        userId: 'user-1',
        projectId: 'project-1',
        requestId: 'req-1',
        requestedModel: 'openrouter/auto-free',
        actualModel: 'deepseek/deepseek-chat-v3-0324:free',
        inputTokens: 1200,
        outputTokens: 340,
        status: 'succeeded',
        durationMs: 4200,
      },
      { prompt: 0, completion: 0 },
    );

    expect(row.actualModel).toBe('deepseek/deepseek-chat-v3-0324:free');
    expect(row.requestedModel).toBe('openrouter/auto-free');
    expect(row.totalTokens).toBe(1540);
    expect(row.costUsd).toBe(0);
    expect(row.costSource).toBe('verified-free');
    expect(row.status).toBe('succeeded');
  });

  it('keeps cost unknown when the model has no advertised pricing', () => {
    const row = buildUsageRow(
      {
        userId: 'user-1',
        actualModel: 'vendor/unknown-model',
        inputTokens: 10,
        outputTokens: 5,
        status: 'succeeded',
      },
      null,
    );
    expect(row.costUsd).toBeNull();
    expect(row.costSource).toBe('unknown');
    expect(row.totalTokens).toBe(15);
  });

  it('records failed attempts without inventing tokens', () => {
    const row = buildUsageRow(
      {
        userId: 'user-1',
        actualModel: 'vendor/model:free',
        inputTokens: 0,
        outputTokens: 0,
        status: 'failed',
        errorCode: 'x'.repeat(400),
      },
      { prompt: 0, completion: 0 },
    );
    expect(row.status).toBe('failed');
    expect(row.totalTokens).toBe(0);
    expect(row.errorCode).toHaveLength(120);
  });
});

describe('resolveRangeParams', () => {
  const now = new Date('2026-11-29T12:00:00.000Z');

  it('defaults to seven days', () => {
    const range = resolveRangeParams(new URLSearchParams(), now);
    expect(range?.to.toISOString()).toBe(now.toISOString());
    expect(now.getTime() - range!.from.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('supports today and 30 days presets', () => {
    expect(resolveRangeParams(new URLSearchParams('range=today'), now)!.from.getTime()).toBe(
      now.getTime() - 24 * 60 * 60 * 1000,
    );
    expect(resolveRangeParams(new URLSearchParams('range=30d'), now)!.from.getTime()).toBe(
      now.getTime() - 30 * 24 * 60 * 60 * 1000,
    );
  });

  it('accepts a custom range inside the limit', () => {
    const range = resolveRangeParams(
      new URLSearchParams('range=custom&from=2026-11-01T00:00:00.000Z&to=2026-11-10T00:00:00.000Z'),
      now,
    );
    expect(range?.from.toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });

  it('rejects unknown presets, inverted ranges and oversized windows', () => {
    expect(resolveRangeParams(new URLSearchParams('range=all'), now)).toBeNull();
    expect(resolveRangeParams(new URLSearchParams('range=custom'), now)).toBeNull();
    expect(
      resolveRangeParams(new URLSearchParams('range=custom&from=2026-11-10T00:00:00.000Z&to=2026-11-01T00:00:00.000Z'), now),
    ).toBeNull();
    expect(
      resolveRangeParams(new URLSearchParams('range=custom&from=2020-01-01T00:00:00.000Z&to=2026-11-01T00:00:00.000Z'), now),
    ).toBeNull();
  });

  it('clamps a normalized range to the maximum window', () => {
    const range = normalizeRange(new Date('2000-01-01T00:00:00.000Z'), new Date('2026-01-01T00:00:00.000Z'));
    const days = (range.to.getTime() - range.from.getTime()) / (24 * 60 * 60 * 1000);
    expect(days).toBeLessThanOrEqual(MAX_RANGE_DAYS);
  });
});
