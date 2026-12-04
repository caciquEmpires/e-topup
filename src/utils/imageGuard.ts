/** Vérifie que des données base64 sont réellement une image PNG ou JPEG (magic bytes). */
export const MAX_SCAN_IMAGE_BYTES = 6 * 1024 * 1024;

export function detectImageMime(base64: string): 'image/png' | 'image/jpeg' | null {
  const cleaned = base64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(cleaned)) return null;
  let head: Buffer;
  try {
    head = Buffer.from(cleaned.slice(0, 24), 'base64');
  } catch {
    return null;
  }
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

export function estimateBase64Bytes(base64: string): number {
  const cleaned = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.floor((cleaned.length * 3) / 4) - padding;
}
