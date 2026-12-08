import React, { useState } from 'react';
import { Shield } from 'lucide-react';
import { isSafeMediaSrc } from '../../core/sanitize';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  loading?: 'lazy' | 'eager';
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
  loading = 'lazy',
}) => {
  const [failed, setFailed] = useState(false);
  const safe = isSafeMediaSrc(src);

  if (!safe || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-[#102B46] text-white/80 p-4 text-center ${className}`}
      >
        <Shield className="w-6 h-6 text-[#00B4D8] mb-1.5" aria-hidden="true" />
        <span className="text-xs font-medium leading-snug max-w-[220px]">
          {fallbackLabel ?? alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
