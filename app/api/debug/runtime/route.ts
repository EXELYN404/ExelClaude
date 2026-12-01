import { NextResponse } from 'next/server';
import { createRequire } from 'node:module';
import { requireUser } from '@/lib/auth/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await requireUser();

  let sandboxLoad = 'not attempted';
  try {
    await import('@vercel/sandbox');
    sandboxLoad = 'ok';
  } catch (error) {
    sandboxLoad = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }

  let serdeRequire = 'not attempted';
  try {
    createRequire(import.meta.url)('@workflow/serde');
    serdeRequire = 'ok';
  } catch (error) {
    serdeRequire = error instanceof Error ? `${error.name}: ${error.message.slice(0, 120)}` : String(error);
  }

  return NextResponse.json({
    node: process.version,
    requireEsm: (process.features as unknown as Record<string, unknown>)?.require_module ?? null,
    sandboxLoad,
    serdeRequire,
  });
}
