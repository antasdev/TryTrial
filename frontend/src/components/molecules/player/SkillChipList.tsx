import type { PlayerSkill } from '../../../types/player.types';
import { Badge } from '../../atoms/Badge';

export interface SkillChipListProps {
  skills: PlayerSkill[];
  emptyText?: string;
  maxVisible?: number;
}

export function SkillChipList({
  skills,
  emptyText = 'No football skills added yet.',
  maxVisible,
}: SkillChipListProps) {
  if (skills.length === 0) {
    return <p className="text-xs text-text-muted">{emptyText}</p>;
  }

  const visibleSkills =
    maxVisible !== undefined && skills.length > maxVisible
      ? skills.slice(0, maxVisible)
      : skills;
  const hiddenCount =
    maxVisible !== undefined && skills.length > maxVisible
      ? skills.length - maxVisible
      : 0;

  return (
    <div className="flex flex-wrap gap-2">
      {visibleSkills.map((skill) => (
        <Badge key={skill.id} tone="neutral">
          {skill.name}
        </Badge>
      ))}
      {hiddenCount > 0 ? (
        <Badge tone="neutral">+{hiddenCount} more</Badge>
      ) : null}
    </div>
  );
}
