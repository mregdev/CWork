'use client';

import { UserRound } from 'lucide-react';

import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';

export function MemberAvatar({
  id,
  name,
  className,
  revision = 0,
}: {
  id: string;
  name: string;
  className?: string;
  revision?: number;
}) {
  return (
    <Avatar className={className} aria-label={name}>
      {id ? (
        <AvatarImage
          src={`/api/users/${encodeURIComponent(id)}/avatar?v=${revision}`}
          alt={name}
        />
      ) : null}
      <AvatarFallback className="member-avatar-fallback">
        <UserRound aria-hidden="true" />
      </AvatarFallback>
    </Avatar>
  );
}
