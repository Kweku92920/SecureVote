import React from "react";
import { Pencil, Trash2, Pause, Play, Square, RotateCcw, Users, Vote, FileCheck2 } from "lucide-react";
import { Badge, Button, Card, getAccentPalette, statusToTone } from "./ui";

const statusActionMeta = {
  active: { label: "Pause", icon: Pause },
  paused: { label: "End", icon: Square },
  ended: { label: "Restart", icon: RotateCcw },
  draft: { label: "Start", icon: Play },
};

const statusLabel = {
  active: "Open Now",
  paused: "Paused",
  ended: "Ended",
  draft: "Draft",
};

const ElectionCard = ({
  title,
  dateRange,
  description,
  candidates,
  votes,
  status,
  reconciliationStatus,
  colorIndex = 0,
  onDetails,
  onViewReport,
  onStatusChange,
  onEdit,
  onDelete,
}) => {
  const action = statusActionMeta[status] || statusActionMeta.draft;
  const ActionIcon = action.icon;
  const palette = getAccentPalette(colorIndex);

  return (
    <Card interactive className="overflow-hidden flex flex-col justify-between text-left">
      <div className={`h-1.5 w-full bg-gradient-to-r ${palette.bar}`} aria-hidden="true" />
      <div className="p-5 flex flex-col justify-between gap-5 flex-1">
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-[16px] font-bold text-[var(--sv-text)] leading-snug min-w-0">
              {title}
            </h3>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <Badge tone={statusToTone(status)}>{statusLabel[status] || status}</Badge>
              {reconciliationStatus && (
                <Badge tone={reconciliationStatus === "reconciled" ? "success" : "danger"}>
                  {reconciliationStatus === "reconciled" ? "Reconciled" : "Discrepancy"}
                </Badge>
              )}
            </div>
          </div>

          <p className="text-[12.5px] font-semibold text-[var(--sv-text-muted)] tabular-nums">
            {dateRange}
          </p>

          <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed line-clamp-2">
            {description}
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-4 text-[12.5px] font-semibold text-[var(--sv-text-muted)] tabular-nums pt-3.5 border-t border-[var(--sv-border)]">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              <strong className="font-bold text-[var(--sv-text)]">{candidates}</strong>{" "}
              {candidates === 1 ? "candidate" : "candidates"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Vote className="w-3.5 h-3.5" aria-hidden="true" />
              <strong className="font-bold text-[var(--sv-text)]">{(votes ?? 0).toLocaleString()}</strong>{" "}
              votes
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {onDetails && (
                <Button variant="secondary" size="sm" onClick={onDetails}>
                  Details
                </Button>
              )}
              {onViewReport && (
                <Button variant="secondary" size="sm" onClick={onViewReport}>
                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Report
                </Button>
              )}
              {onStatusChange && (
                <Button variant="ghost" size="sm" onClick={onStatusChange}>
                  <ActionIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  {action.label}
                </Button>
              )}
            </div>
            <div className="inline-flex items-center gap-1 shrink-0">
              {onEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onEdit}
                  aria-label={`Edit ${title}`}
                  title="Edit election"
                  className="h-8.5 w-8.5"
                >
                  <Pencil className="w-4 h-4" />
                </Button>
              )}
              {onDelete && (
                <Button
                  variant="dangerGhost"
                  size="icon"
                  onClick={onDelete}
                  aria-label={`Delete ${title}`}
                  title="Delete election"
                  className="h-8.5 w-8.5"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default ElectionCard;
