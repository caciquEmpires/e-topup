import React, { useState } from 'react';

interface PlatformLogoBadgeProps {
  logoUrl?: string;
  badgeEmoji?: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<PlatformLogoBadgeProps['size']>, string> = {
  sm: 'w-9 h-9 rounded-lg text-lg',
  md: 'w-11 h-11 rounded-xl text-xl',
  lg: 'w-14 h-14 rounded-xl text-2xl',
};

export const PlatformLogoBadge: React.FC<PlatformLogoBadgeProps> = ({
  logoUrl,
  badgeEmoji = '🎮',
  alt,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUrl = (logoUrl || '').trim();
  const showImage = cleanUrl.length > 0 && !imgFailed;

  return (
    <div
      className={`${SIZE_CLASSES[size]} bg-zinc-100 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center overflow-hidden shrink-0`}
    >
      {showImage ? (
        <img
          src={cleanUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-1"
        />
      ) : (
        <span aria-hidden="true">{badgeEmoji || '🎮'}</span>
      )}
    </div>
  );
};
