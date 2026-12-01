/**
 * "Draw me a picture" detection. Pure and conservative: a generation verb plus
 * an image noun, so "the image is broken on the page" stays a code turn.
 */

const GENERATION_VERB =
  /\b(buat|buatkan|bikin|bikinkan|gambar(?:kan)?|lukis(?:kan)?|generate|create|draw|render|design|make)\b/i;
const IMAGE_NOUN =
  /\b(gambar|image|images|foto|photo|ilustrasi|illustration|logo|poster|banner|thumbnail|wallpaper|artwork|seni|sketsa|sketch|avatar|icon|maskot|mascot)\b/i;
const NOT_GENERATION =
  /\b(perbaiki|fix|ubah|edit|hapus|delete|ganti|replace|analisis|analyze|baca|read|jelaskan|explain)\b/i;

export function isImageRequest(message: string | null | undefined): boolean {
  const text = (message ?? '').trim();
  if (text.length < 6) return false;
  if (!GENERATION_VERB.test(text) || !IMAGE_NOUN.test(text)) return false;
  // "edit the logo in the header" is a workspace task, not a new picture.
  return !NOT_GENERATION.test(text);
}

/** Strip directives so the prompt sent upstream is just the picture request. */
export function imagePromptFrom(message: string): string {
  const stripped = message
    .replace(
      /^[\s\S]*?(?:buatkan|buat|bikin|bikinkan|gambarkan|lukiskan|generate|create|draw|render|design|make)\s*/i,
      '',
    )
    .replace(
      /^(?:sebuah|the\s+image|an?\s+image|an?\s+picture|gambar|image|picture|foto|ilustrasi)\s+(?:of|tentang|dari)?\s*/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.slice(0, 500) || message.slice(0, 500);
}
