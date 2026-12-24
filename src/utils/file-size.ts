/** Taille lisible : 780 Ko, 4,2 Mo. Utilisé par la fiche produit et le stock. */
export function formatFileSize(bytes?: number | null): string {
  const value = Number(bytes) || 0
  if (value <= 0) return '—'
  if (value < 1024) return `${value} o`
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} Ko`
  return `${(value / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`
}
