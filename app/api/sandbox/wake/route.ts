import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { HF_SANDBOX_URL, wakeSandbox } from '@/lib/sandbox/hf';

/** Lightweight wake-up ping for the Hugging Face Space. */
export async function POST() {
  await requireUser();
  const awake = await wakeSandbox();
  return NextResponse.json(
    { awake, url: HF_SANDBOX_URL },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
