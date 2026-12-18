import { useId } from 'react';
import type { IconType } from 'react-icons';
import { FaFacebookF, FaInstagram, FaTiktok, FaYoutube, FaXTwitter, FaLinkedinIn } from 'react-icons/fa6';
import type { SocialNetwork } from '@/lib/social-links';

const ICONS: Record<SocialNetwork, IconType> = {
  facebook: FaFacebookF, instagram: FaInstagram, tiktok: FaTiktok,
  youtube: FaYoutube, x: FaXTwitter, linkedin: FaLinkedinIn,
};
const COLORS: Record<SocialNetwork, string> = {
  facebook: '#1877F2', instagram: '#E1306C', tiktok: '#000000',
  youtube: '#FF0000', x: '#000000', linkedin: '#0A66C2',
};

export function SocialIcon({ network, className }: { network: SocialNetwork; className?: string }) {
  const Icon = ICONS[network];
  const gradientId = `instagram-${useId().replace(/:/g, '')}`;
  if (network === 'instagram') {
    return <>
      <svg aria-hidden="true" width="0" height="0" className="absolute overflow-hidden">
        <defs><linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#FCAF45" /><stop offset="35%" stopColor="#F77737" />
          <stop offset="65%" stopColor="#E1306C" /><stop offset="100%" stopColor="#833AB4" />
        </linearGradient></defs>
      </svg>
      <Icon aria-hidden="true" className={className} style={{ fill: `url(#${gradientId})` }} />
    </>;
  }
  return <Icon aria-hidden="true" className={className} style={{ color: COLORS[network] }} />;
}
