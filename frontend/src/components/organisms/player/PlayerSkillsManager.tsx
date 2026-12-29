import { useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { mapPlayerErrorMessage } from '../../../hooks/usePlayerProfile';
import type {
  AddPlayerSkillRequest,
  PlayerSkill,
  SkillCatalogItem,
} from '../../../types/player.types';
import { Alert } from '../../atoms/Alert';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';
import { Label } from '../../atoms/Label';
import { Loader } from '../../atoms/Loader';

export interface PlayerSkillsManagerProps {
  skills: PlayerSkill[];
  catalog: SkillCatalogItem[];
  isLoadingCatalog: boolean;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
  isAdding: boolean;
  isRemoving: boolean;
  onAddSkill: (payload: AddPlayerSkillRequest) => Promise<PlayerSkill[]>;
  onRemoveSkill: (skillId: string) => Promise<PlayerSkill[]>;
}

const SELECT_CLASSES =
  'h-[var(--height-input)] w-full rounded-input border border-border-subtle bg-bg-input px-3.5 text-sm text-text-primary transition-colors focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--ring-default)] disabled:cursor-not-allowed disabled:opacity-60';

export function PlayerSkillsManager({
  skills,
  catalog,
  isLoadingCatalog,
  catalogError,
  onRetryCatalog,
  isAdding,
  isRemoving,
  onAddSkill,
  onRemoveSkill,
}: PlayerSkillsManagerProps) {
  const [selectedSkillId, setSelectedSkillId] = useState('');
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const assignedSkillIds = new Set(skills.map((skill) => skill.skillId));
  const availableSkills = catalog.filter(
    (item) => !assignedSkillIds.has(item.id),
  );

  const effectiveSelectedId = availableSkills.some(
    (item) => item.id === selectedSkillId,
  )
    ? selectedSkillId
    : (availableSkills[0]?.id ?? '');

  const orderedAssigned = [...skills].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  const addSkillById = async (skillId: string): Promise<void> => {
    if (isAdding || isRemoving || !skillId) return;
    if (assignedSkillIds.has(skillId)) {
      setErrorMessage('This football skill is already added.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setPendingSkillId(skillId);

    try {
      await onAddSkill({ skillId });
      setSelectedSkillId('');
      setSuccessMessage('Football skill added.');
    } catch (error: unknown) {
      setErrorMessage(
        mapPlayerErrorMessage(
          error,
          'Unable to add football skill right now.',
        ),
      );
    } finally {
      setPendingSkillId(null);
    }
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    await addSkillById(effectiveSelectedId);
  };

  const handleRemove = async (skillId: string): Promise<void> => {
    if (isRemoving || isAdding) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setPendingSkillId(skillId);

    try {
      await onRemoveSkill(skillId);
      setSuccessMessage('Football skill removed.');
    } catch (error: unknown) {
      setErrorMessage(
        mapPlayerErrorMessage(
          error,
          'Unable to remove football skill right now.',
        ),
      );
    } finally {
      setPendingSkillId(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-text-primary">
            <Sparkles
              className="h-5 w-5 text-accent-bright"
              aria-hidden="true"
            />
            <span>Football Skills</span>
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Highlight your key on-pitch abilities from the TryTrial skills
            catalog.
          </p>
        </div>
        <Badge tone="neutral">{skills.length} selected</Badge>
      </div>

      <Divider className="my-5" />

      {errorMessage ? (
        <Alert variant="error" className="mb-4">
          {errorMessage}
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert variant="success" className="mb-4">
          {successMessage}
        </Alert>
      ) : null}

      {/* Selected Skills */}
      <div className="space-y-3">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
          Selected Skills
        </h3>

        {orderedAssigned.length === 0 ? (
          <p className="rounded-input border border-border-subtle bg-bg-input p-3.5 text-xs text-text-muted">
            No skills added yet. Choose skills from the catalog below.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {orderedAssigned.map((skill) => {
              const isItemRemoving =
                isRemoving && pendingSkillId === skill.skillId;

              return (
                <div
                  key={skill.id}
                  className="inline-flex items-center gap-2 rounded-full border border-border-accent bg-bg-accent-subtle/60 py-1 pl-3 pr-1.5"
                >
                  <span className="text-xs font-semibold text-text-primary">
                    {skill.name}
                  </span>
                  <button
                    type="button"
                    disabled={isAdding || isRemoving}
                    aria-label={`Remove ${skill.name} skill`}
                    onClick={() => void handleRemove(skill.skillId)}
                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isItemRemoving ? (
                      <span className="text-[10px]">…</span>
                    ) : (
                      <X className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Divider className="my-5" />

      {/* Add Skills */}
      <div className="space-y-4">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-muted">
          Add Skills From Catalog
        </h3>

        {isLoadingCatalog ? (
          <Loader
            size="sm"
            label="Loading skills catalog..."
            className="py-2 text-xs [&_svg]:text-accent-bright"
          />
        ) : catalogError ? (
          <Alert variant="error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{catalogError}</span>
              {onRetryCatalog ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  }
                  onClick={onRetryCatalog}
                >
                  Retry
                </Button>
              ) : null}
            </div>
          </Alert>
        ) : catalog.length === 0 ? (
          <p className="text-xs text-text-muted">
            Skills catalog is currently empty. Check back later.
          </p>
        ) : availableSkills.length === 0 ? (
          <p className="text-xs text-text-secondary">
            You have selected every skill currently available in the catalog.
          </p>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <Label htmlFor="player-add-skill-select">Choose Skill</Label>
                <select
                  id="player-add-skill-select"
                  value={effectiveSelectedId}
                  disabled={isAdding || isRemoving}
                  onChange={(event) => setSelectedSkillId(event.target.value)}
                  className={SELECT_CLASSES}
                >
                  {availableSkills.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isAdding && pendingSkillId === effectiveSelectedId}
                loadingText="Adding..."
                disabled={isAdding || isRemoving || !effectiveSelectedId}
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Add Skill
              </Button>
            </form>

            <div className="space-y-2">
              <p className="text-[11px] text-text-muted">
                Quick-add available skills:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {availableSkills.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isAdding || isRemoving}
                    onClick={() => void addSkillById(item.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-subtle bg-bg-input px-2.5 py-1 text-xs text-text-secondary transition-colors hover:border-border-accent hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3 text-accent-bright" aria-hidden="true" />
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
