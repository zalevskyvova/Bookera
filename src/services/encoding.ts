export function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) return new TextDecoder().decode(bytes);
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes);

  const prefix = new TextDecoder().decode(bytes.subarray(0, 512));
  const encoding = /^\s*<\?xml\s+[^?]*?\bencoding\s*=\s*["']([^"']+)["']/i.exec(prefix)?.[1];
  for (const label of [encoding, 'utf-8']) {
    if (!label) continue;
    try {
      return new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {
      // Unsupported label or invalid byte sequence.
    }
  }
  return new TextDecoder('windows-1251').decode(bytes);
}
