import React, { useState } from 'react';

interface EtopupLogoProps {
  variant?: 'header' | 'receipt';
  className?: string;
}

export const ETOPUP_LOGO_PATH = '/assets/aistudio/-topup_e251e601.png';

export const EtopupLogo: React.FC<EtopupLogoProps> = ({
  variant = 'header',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const heightClass = variant === 'receipt' ? 'h-9 sm:h-10' : 'h-8 sm:h-9';

  if (imgFailed) {
    return (
      <span
        className={`inline-flex items-center font-display font-bold tracking-tight text-amber-400 whitespace-nowrap select-none ${className}`}
      >
        e-topup
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center select-none shrink-0 ${
        variant === 'header'
          ? 'bg-zinc-950 dark:bg-transparent px-2.5 py-1 dark:p-0 rounded-lg border border-zinc-900/10 dark:border-transparent'
          : ''
      } ${className}`}
    >
      <img
        src={ETOPUP_LOGO_PATH}
        alt="E-TOPUP"
        onError={() => setImgFailed(true)}
        className={`${heightClass} w-auto object-contain`}
      />
    </span>
  );
};
