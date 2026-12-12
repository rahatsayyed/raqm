'use client';

import type { AnchorHTMLAttributes } from 'react';
import { scrollToHash } from './SmoothScrollProvider';

export function HashAnchor({ hash, children, ...rest }: { hash: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={`/${hash}`}
      {...rest}
      onClick={(e) => {
        if (!document.querySelector(hash)) return;
        e.preventDefault();
        scrollToHash(hash);
      }}
    >
      {children}
    </a>
  );
}
