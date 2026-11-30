/**
 * Pure attachment helpers: safe to import from client bundles and tests.
 */

export type AttachmentKind = 'image' | 'document';

export interface UserContentAttachment {
  name: string;
  url: string;
  mime?: string;
  kind: AttachmentKind;
  text?: string;
}

const TEXT_MIME =
  /^(text\/|application\/(json|xml|javascript|typescript|x-yaml|yaml|sql|graphql|toml|x-sh))/i;
const TEXT_EXT =
  /\.(txt|md|markdown|csv|tsv|json|jsonc|ya?ml|toml|ini|env|log|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|php|sh|bash|sql|graphql|gql|vue|svelte)$/i;

export function classifyAttachment(name: string, mime?: string): AttachmentKind {
  if (mime?.startsWith('image/')) return 'image';
  return 'document';
}

export function isTextLike(name: string, mime?: string): boolean {
  if (mime && TEXT_MIME.test(mime)) return true;
  return TEXT_EXT.test(name);
}

const MAX_ATTACHMENT_CHARS = 60_000;

/**
 * Images travel as image parts so a vision layer can look at them; document
 * text is inlined because no free upstream can open a link by itself.
 */
export function buildUserContent(
  instruction: string,
  images: Array<{ url: string; name?: string }> | undefined,
  attachments: UserContentAttachment[] | undefined,
) {
  const documents = (attachments ?? []).filter((item) => item.kind === 'document' && item.text);
  const imageParts = [
    ...(images ?? []),
    ...(attachments ?? []).filter((item) => item.kind === 'image'),
  ];

  let text = instruction;
  for (const document of documents) {
    const full = document.text ?? '';
    const body = full.slice(0, MAX_ATTACHMENT_CHARS);
    const truncated = full.length > MAX_ATTACHMENT_CHARS ? '\n… (dipotong)' : '';
    text += `\n\n## File terlampir: ${document.name}\n\`\`\`\n${body}${truncated}\n\`\`\``;
  }

  const validImages = imageParts.filter((image) => /^https?:\/\//i.test(image.url));
  if (validImages.length === 0) return text;

  const parts: Array<Record<string, unknown>> = [{ type: 'text', text }];
  for (const image of validImages) {
    parts.push({ type: 'image', image: new URL(image.url) });
  }
  return parts;
}
