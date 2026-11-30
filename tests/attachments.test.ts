import { describe, expect, it } from 'vitest';
import {
  buildUserContent,
  classifyAttachment,
  isTextLike,
} from '@/lib/attachments/shared';

describe('classifyAttachment', () => {
  it('treats images as vision input', () => {
    expect(classifyAttachment('foto.png', 'image/png')).toBe('image');
  });

  it('treats everything else as a document', () => {
    expect(classifyAttachment('laporan.pdf', 'application/pdf')).toBe('document');
    expect(classifyAttachment('data.csv', 'text/csv')).toBe('document');
    expect(classifyAttachment('tanpa-tipe.bin', '')).toBe('document');
  });
});

describe('isTextLike', () => {
  it('accepts text by mime or by extension', () => {
    expect(isTextLike('a.txt', 'text/plain')).toBe(true);
    expect(isTextLike('src/app.tsx', '')).toBe(true);
    expect(isTextLike('data.csv', 'application/octet-stream')).toBe(true);
  });

  it('rejects binaries that need a parser', () => {
    expect(isTextLike('foto.png', 'image/png')).toBe(false);
    expect(isTextLike('arsip.zip', 'application/zip')).toBe(false);
  });
});

describe('buildUserContent', () => {
  it('returns the plain instruction when nothing is attached', () => {
    expect(buildUserContent('halo', undefined, undefined)).toBe('halo');
  });

  it('inlines document text so the model can read the file', () => {
    const content = buildUserContent('ringkas file ini', undefined, [
      { name: 'catatan.md', url: 'https://x.test/a.md', kind: 'document', text: '# Judul' },
    ]);
    expect(typeof content).toBe('string');
    expect(content).toContain('File terlampir: catatan.md');
    expect(content).toContain('# Judul');
  });

  it('sends images as image parts next to the text', () => {
    const content = buildUserContent('apa isi gambar ini', [{ url: 'https://x.test/a.png' }], [
      { name: 'catatan.txt', url: 'https://x.test/a.txt', kind: 'document', text: 'isi' },
    ]);
    expect(Array.isArray(content)).toBe(true);
    const parts = content as Array<Record<string, unknown>>;
    expect(parts[0].type).toBe('text');
    expect(String(parts[0].text)).toContain('isi');
    expect(parts[1].type).toBe('image');
  });

  it('ignores attachment URLs that are not absolute', () => {
    const content = buildUserContent('lihat', [{ url: '/api/assets/p/a.png' }], undefined);
    expect(content).toBe('lihat');
  });
});
