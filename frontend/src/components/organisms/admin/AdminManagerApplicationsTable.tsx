import { Eye } from 'lucide-react';
import type { AdminManagerApplicationSummaryItem } from '../../../types/club.types';
import { Badge } from '../../atoms/Badge';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Loader } from '../../atoms/Loader';

export interface AdminManagerApplicationsTableProps {
  items: AdminManagerApplicationSummaryItem[];
  isLoading: boolean;
  onInspect: (applicationId: string) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function statusTone(
  status: AdminManagerApplicationSummaryItem['status'],
): 'emerald' | 'crimson' | 'neutral' {
  if (status === 'APPROVED') return 'emerald';
  if (status === 'REJECTED') return 'crimson';
  return 'neutral';
}

export function AdminManagerApplicationsTable({
  items,
  isLoading,
  onInspect,
}: AdminManagerApplicationsTableProps) {
  if (isLoading) {
    return (
      <Card className="flex min-h-[220px] items-center justify-center">
        <Loader
          size="lg"
          label="Loading manager applications..."
          className="text-sm [&_svg]:text-accent-bright"
        />
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <Card className="py-10 text-center">
        <p className="text-sm text-text-secondary">
          No manager applications match the current filters.
        </p>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border-subtle bg-bg-input text-[10px] font-semibold tracking-[0.12em] uppercase text-text-muted">
              <th className="px-4 py-3">Applicant</th>
              <th className="px-4 py-3">Proposed Club</th>
              <th className="px-4 py-3">District</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Submitted</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {items.map((item) => (
              <tr
                key={item.id}
                className="transition-colors hover:bg-white/[0.02]"
              >
                <td className="px-4 py-3">
                  <div className="font-semibold text-text-primary">
                    {item.applicant.displayName ??
                      item.applicant.userName ??
                      'Applicant'}
                  </div>
                  <div className="text-[11px] text-text-muted">
                    {item.applicant.email}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-text-primary">
                    {item.proposedClubName}
                  </div>
                  <div className="text-[11px] text-text-muted">
                    {item.proposedLocation}
                  </div>
                </td>
                <td className="px-4 py-3 text-text-secondary">
                  {item.proposedDistrict}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                </td>
                <td className="px-4 py-3 text-text-secondary">
                  {formatDate(item.createdAt)}
                </td>
                <td className="px-4 py-3 text-right">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => onInspect(item.id)}
                  >
                    Inspect
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
