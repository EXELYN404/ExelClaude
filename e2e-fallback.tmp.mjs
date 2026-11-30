import { chromium } from '/workspace/project/ExelClaude/node_modules/playwright-core/index.mjs';
import { PrismaClient } from '@prisma/client';
const BASE = 'https://work-1-cskjkxcbqduuoqjj.prod-runtime.all-hands.dev';
const prisma = new PrismaClient();
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = `fb-${Date.now()}@example.test`;
const u = await (await fetch(`${SUPABASE}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password: 'SmokeTest1234', email_confirm: true }),
})).json();
await prisma.user.upsert({ where: { id: u.id }, create: { id: u.id, email }, update: {} });
const project = await prisma.project.create({ data: { userId: u.id, name: 'fallback e2e' } });
const pkg = JSON.stringify({ name: 'app', private: true, scripts: { dev: 'next dev' } }, null, 2);
await prisma.projectFile.create({ data: { projectId: project.id, path: 'package.json', content: pkg, size: pkg.length } });
const context = await chromium.launchPersistentContext(`/tmp/fb-${Date.now()}`, {
  executablePath: '/usr/bin/chromium', headless: true, viewport: { width: 1440, height: 900 }, args: ['--no-sandbox'],
});
const page = await context.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
await page.fill('input[type="email"]', email);
await page.fill('input[type="password"]', 'SmokeTest1234');
await page.click('button[type="submit"]');
await page.waitForTimeout(8000);
await page.goto(`${BASE}/${project.id}/chat`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('textarea', { timeout: 240000 });
await page.waitForTimeout(3000);
const composer = page.locator('textarea').first();
await composer.click();
await composer.fill('jalankan ls -la');
await page.keyboard.press('Enter');

let card = 0;
let reply = '';
let leaked = '';
for (let i = 0; i < 50; i += 1) {
  await page.waitForTimeout(4000);
  card = await page.getByText(/^run command$/i).count();
  const row = await prisma.message.findFirst({
    where: { projectId: project.id, messageType: 'chat', role: 'assistant' },
    orderBy: { createdAt: 'desc' },
    select: { content: true },
  });
  reply = row?.content ?? '';
  const text = await page.locator('body').innerText();
  leaked = ['kilo', 'cloudflare', 'mistral', 'groq', 'openrouter', 'github models'].find((n) =>
    new RegExp(n, 'i').test(text),
  ) ?? '';
  if (card > 0 && reply) break;
}
console.log(card > 0 ? 'PASS tool card rendered' : 'FAIL no tool card');
console.log(reply ? `PASS assistant replied: ${reply.slice(0, 50)}` : 'FAIL no assistant reply');
console.log(leaked ? `FAIL provider leaked in UI: ${leaked}` : 'PASS no provider name in UI');
await page.screenshot({ path: '/tmp/fallback.png' });
await context.close();
await prisma.$executeRawUnsafe(`delete from auth.users where id = '${u.id}'`);
await prisma.$disconnect();
