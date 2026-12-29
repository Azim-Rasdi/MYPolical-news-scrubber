import type { Response } from 'undici';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…',
};

/** Decodes in a single pass, so "&amp;lt;" becomes "&lt;" and not "<". */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (match, hex, dec, name) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
    return valid ? String.fromCodePoint(code) : '';
  });
}

export function stripHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return decodeEntities(raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads at most maxBytes, then stops the download instead of buffering the rest. */
export async function readCapped(
  response: Pick<Response, 'body'>,
  maxBytes: number
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: '', truncated: false };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let remaining = maxBytes;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text: text + decoder.decode(), truncated: false };
    const chunk = value as Uint8Array;
    if (chunk.byteLength > remaining) {
      text += decoder.decode(chunk.subarray(0, remaining));
      await reader.cancel();
      return { text, truncated: true };
    }
    text += decoder.decode(chunk, { stream: true });
    remaining -= chunk.byteLength;
  }
}

export function hasCjk(text?: string): boolean {
  return Boolean(text) && /[\u3400-\u9fff\uf900-\ufaff]/.test(text!);
}
