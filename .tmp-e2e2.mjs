import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE = process.env.E2E_BASE ?? 'https://exelyn-ai.vercel.app';
const cookie = fs.readFileSync('/tmp/cookie.txt', 'utf8').trim();
const headers = { cookie: `sb-exelyn-auth-token=${cookie}`, 'content-type': 'application/json' };
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const created = await fetch(`${BASE}/api/projects`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ project_id: `e2e-${Date.now()}`, name: 'E2E Senja', preferredCli: 'claude' }),
});
const createdBody = await created.json();
const projectId = createdBody?.data?.project_id ?? createdBody?.data?.id;
log('project ->', created.status, projectId);
if (!projectId) { log('create failed', JSON.stringify(createdBody).slice(0, 300)); process.exit(1); }

const conversationId = randomUUID();
const prisma = new PrismaClient();

async function act(instruction) {
  const requestId = randomUUID();
  const res = await fetch(`${BASE}/api/chat/${projectId}/act`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ instruction, mode: 'agent', conversationId, requestId }),
  });
  log('act ->', res.status, instruction.slice(0, 60));
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await sleep(4000);
    const req = await prisma.userRequest.findUnique({ where: { id: requestId }, select: { status: true, errorMessage: true } }).catch(() => null);
    if (req && ['completed', 'failed', 'cancelled'].includes(req.status)) {
      log('request', req.status, (req.errorMessage ?? '').slice(0, 120));
      return req.status;
    }
  }
  log('request timeout (invocation cap)');
  return 'timeout';
}

const instruction =
  "Buat landing page di app/page.tsx untuk kedai kopi 'Senja': judul besar 'Senja Coffee', satu paragraf deskripsi, dan tombol 'Pesan Sekarang'. Pakai Tailwind. Jangan ubah file konfigurasi.";
let status = await act(instruction);
for (let follow = 1; follow <= 2 && status !== 'completed'; follow += 1) {
  status = await act('Lanjutkan sampai app/page.tsx selesai dan build lolos.');
}

const start = await fetch(`${BASE}/api/projects/${projectId}/preview/start`, { method: 'POST', headers });
log('preview start ->', start.status, (await start.text()).slice(0, 160));

let preview = null;
for (let i = 0; i < 30; i += 1) {
  await sleep(10_000);
  const res = await fetch(`${BASE}/api/projects/${projectId}/preview/status`, { headers });
  const body = await res.json();
  preview = body?.data ?? null;
  log('preview:', JSON.stringify(preview).slice(0, 160));
  if (preview?.status === 'running' || preview?.status === 'error') break;
}

if (preview?.url) {
  const target = preview.url.startsWith('http') ? preview.url : `${BASE}${preview.url}`;
  const html = await fetch(target, { headers });
  const text = await html.text();
  fs.writeFileSync('/tmp/preview2.html', text);
  log('preview fetch:', html.status, 'bytes:', text.length);
  log('has Senja Coffee:', text.includes('Senja Coffee'), '| has Pesan Sekarang:', text.includes('Pesan Sekarang'));
  const err = text.match(/Cannot find module '([^']+)'/);
  if (err) log('build error:', err[1]);
}

log('projectId', projectId, 'conversationId', conversationId);
await prisma.$disconnect();
