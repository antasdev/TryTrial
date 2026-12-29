import { Star } from 'lucide-react';
import type { PlayerPosition } from '../../../types/player.types';
import { Badge } from '../../atoms/Badge';

export interface PositionBadgeListProps {
  positions: PlayerPosition[];
  emptyText?: string;
}

export function PositionBadgeList({
  positions,
  emptyText = 'No playing positions added yet.',
}: PositionBadgeListProps) {
  if (positions.length === 0) {
    return <p className="text-xs text-text-muted">{emptyText}</p>;
  }

  const ordered = [...positions].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) {
      return a.isPrimary ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="flex flex-wrap gap-2">
      {ordered.map((position) => (
        <Badge
          key={position.id}
          tone={position.isPrimary ? 'crimson' : 'neutral'}
          icon={
            position.isPrimary ? (
              <Star className="h-3 w-3 fill-current" aria-hidden="true" />
            ) : undefined
          }
        >
          {position.name} ({position.code})
          {position.isPrimary ? ' • Primary' : ''}
        </Badge>
      ))}
    </div>
  );
}
