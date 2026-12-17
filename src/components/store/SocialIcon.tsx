import type { IconType } from 'react-icons';
import { FaFacebookF, FaInstagram, FaTiktok, FaYoutube, FaXTwitter, FaLinkedinIn } from 'react-icons/fa6';
import type { SocialNetwork } from '@/lib/social-links';

const ICONS: Record<SocialNetwork, IconType> = {
  facebook: FaFacebookF, instagram: FaInstagram, tiktok: FaTiktok,
  youtube: FaYoutube, x: FaXTwitter, linkedin: FaLinkedinIn,
};

export function SocialIcon({ network, className }: { network: SocialNetwork; className?: string }) {
  const Icon = ICONS[network];
  return <Icon aria-hidden="true" className={className} />;
}
