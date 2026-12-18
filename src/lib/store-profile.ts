/** Les réglages enregistrés priment sur les anciennes colonnes, y compris lorsqu'ils sont vidés. */
export function storeProfileFields(
  settings: { description?: unknown; country?: unknown },
  legacy: { description?: string | null; address?: string | null },
) {
  return {
    description: typeof settings.description === 'string' ? settings.description : legacy.description || '',
    country: typeof settings.country === 'string' ? settings.country : legacy.address || '',
  };
}
