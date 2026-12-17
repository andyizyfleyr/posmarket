/** Réseaux pris en charge et domaines officiels acceptés pour les liens publics. */
export const SOCIAL_NETWORKS = [
  { key: 'facebook', label: 'Facebook', domains: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com'] },
  { key: 'instagram', label: 'Instagram', domains: ['instagram.com', 'www.instagram.com'] },
  { key: 'tiktok', label: 'TikTok', domains: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com'] },
  { key: 'youtube', label: 'YouTube', domains: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'] },
  { key: 'x', label: 'X', domains: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'] },
  { key: 'linkedin', label: 'LinkedIn', domains: ['linkedin.com', 'www.linkedin.com'] },
] as const;

export type SocialNetwork = typeof SOCIAL_NETWORKS[number]['key'];
export type SocialLinks = Partial<Record<SocialNetwork, string>>;

/** Retourne null pour un lien non sûr, une chaîne vide pour un champ facultatif vide. */
export function normalizeSocialUrl(network: SocialNetwork, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return '';
  if (raw.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(raw)) return null;
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    const config = SOCIAL_NETWORKS.find(item => item.key === network);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !config?.domains.some(domain => domain === url.hostname.toLowerCase())) return null;
    return url.href;
  } catch { return null; }
}

export function validateSocialLinks(value: unknown): { links: SocialLinks; error?: string } {
  if (value == null) return { links: {} };
  if (typeof value !== 'object' || Array.isArray(value)) return { links: {}, error: 'Liens de réseaux sociaux invalides.' };
  const input = value as Record<string, unknown>;
  const links: SocialLinks = {};
  for (const network of SOCIAL_NETWORKS) {
    if (input[network.key] === undefined) continue;
    const url = normalizeSocialUrl(network.key, input[network.key]);
    if (url === null) return { links: {}, error: `Veuillez saisir un lien HTTPS ${network.label} valide.` };
    if (url) links[network.key] = url;
  }
  return { links };
}
