import 'server-only';

import { extractText, getDocumentProxy } from 'unpdf';
import { classifyAttachment, isTextLike, type AttachmentKind } from './attachments/shared';

export { classifyAttachment };
export type { AttachmentKind };

const PDF_MIME = /^application\/pdf$/i;

const MAX_FETCH_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_CHARS = 200_000;

/**
 * Turn an uploaded file into prompt text. Images are left to the vision layer,
 * PDFs are parsed, and anything else binary is reported by name only.
 */
export async function readAttachmentText(
  url: string,
  name: string,
  mime?: string,
): Promise<string | null> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_FETCH_BYTES) return null;

    if (mime && PDF_MIME.test(mime)) {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: true });
      return String(text ?? '').slice(0, MAX_TEXT_CHARS);
    }

    if (isTextLike(name, mime)) {
      return buffer.toString('utf8').slice(0, MAX_TEXT_CHARS);
    }

    return null;
  } catch (error) {
    console.warn('[Attachments] Failed to read file:', name, error);
    return null;
  }
}
