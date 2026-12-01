import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE = process.env.E2E_BASE ?? 'https://exelyn-ai.vercel.app';
const PROJECT = 'project-1796091609458-lub6syg1k';
const cookie = fs.readFileSync('/tmp/cookie.txt', 'utf8').trim();
const headers = { cookie: `sb-exelyn-auth-token=${cookie}`, 'content-type': 'application/json' };

const conversationId = randomUUID();
const requestId = randomUUID();
const instruction =
  process.env.E2E_INSTRUCTION ??
  "Ubah hero di app/page.tsx menjadi landing page kedai kopi 'Kopi Senja': judul besar 'Kopi Senja', satu paragraf deskripsi singkat, dan tombol 'Pesan Sekarang'. Jangan ubah file lain. Setelah selesai, pastikan build lolos.";

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

log('POST act', { conversationId, requestId, instruction });
const act = await fetch(`${BASE}/api/chat/${PROJECT}/act`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ instruction, mode: 'agent', conversationId, requestId }),
});
const actBody = await act.text();
log('act ->', act.status, actBody.slice(0, 300));

const prisma = new PrismaClient();
let lastCount = -1;
let previewLogged = '';
const deadline = Date.now() + Number(process.env.E2E_WAIT_MS ?? 6 * 60_000);

while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 5000));

  const msgs = await prisma.message.findMany({
    where: { projectId: PROJECT, conversationId },
    orderBy: { createdAt: 'asc' },
    select: { role: true, messageType: true, content: true, createdAt: true },
  });
  if (msgs.length !== lastCount) {
    lastCount = msgs.length;
    const last = msgs[msgs.length - 1];
    log('messages:', msgs.length, '|', last?.role, last?.messageType, '|', (last?.content ?? '').replace(/\s+/g, ' ').slice(0, 120));
  }

  const req = await prisma.userRequest.findUnique({ where: { id: requestId }, select: { status: true, errorMessage: true } }).catch(() => null);

  let preview = null;
  try {
    const res = await fetch(`${BASE}/api/projects/${PROJECT}/preview/status`, { headers });
    const body = await res.json();
    preview = body?.data ?? null;
  } catch (error) {
    preview = { state: `fetch-failed: ${error.message}` };
  }
  const snapshot = JSON.stringify(preview);
  if (snapshot !== previewLogged) {
    previewLogged = snapshot;
    log('preview:', snapshot.slice(0, 220));
  }

  if (req && ['completed', 'failed', 'cancelled'].includes(req.status)) {
    log('request terminal:', req.status, req.errorMessage ?? '');
    if (req.status !== 'completed') break;
  }
  if (preview?.state === 'ready' && req?.status === 'completed') break;
}

const finalMsgs = await prisma.message.findMany({
  where: { projectId: PROJECT, conversationId },
  orderBy: { createdAt: 'asc' },
  select: { role: true, messageType: true, content: true },
});
log('FINAL messages:', finalMsgs.length);
for (const m of finalMsgs) log('  ', m.role, m.messageType, (m.content ?? '').replace(/\s+/g, ' ').slice(0, 160));

const previewRes = await fetch(`${BASE}/api/projects/${PROJECT}/preview/status`, { headers });
const previewBody = await previewRes.json();
log('FINAL preview:', JSON.stringify(previewBody?.data ?? previewBody).slice(0, 300));

if (previewBody?.data?.url) {
  const url = previewBody.data.url;
  const target = url.startsWith('http') ? url : `${BASE}${url}`;
  const html = await fetch(target, { headers });
  const text = await html.text();
  fs.writeFileSync('/tmp/preview.html', text);
  log('preview fetch:', html.status, 'bytes:', text.length, '| has Kopi Senja:', text.includes('Kopi Senja'));
  log('preview head:', text.slice(0, 200).replace(/\s+/g, ' '));
}

fs.writeFileSync('/tmp/e2e-result.json', JSON.stringify({ conversationId, requestId }, null, 2));
log('conversationId', conversationId, 'requestId', requestId);
await prisma.$disconnect();
