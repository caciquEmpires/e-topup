/**
 * Masque un code de carte cadeau / PIN sans en révéler plus d'environ 25 %.
 * Les codes courts ne montrent presque rien (l'ancien masquage 4+4 dévoilait
 * 100 % d'un code de 8 caractères).
 */
export function maskGiftCardCode(code: string | null | undefined): string {
  const value = (code ?? '').trim();
  if (!value) return '';
  const n = value.length;
  if (n <= 6) return '•'.repeat(Math.max(n, 4));
  const reveal = Math.min(4, Math.floor(n / 8));
  const hidden = '•'.repeat(Math.min(10, Math.max(4, n - reveal * 2)));
  return `${value.slice(0, reveal)}${hidden}${value.slice(n - reveal)}`;
}
