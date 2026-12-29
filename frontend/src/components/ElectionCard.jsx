import React from "react";
import {
  Pencil,
  Trash2,
  Pause,
  Play,
  Square,
  RotateCcw,
  Users,
  Vote,
  FileCheck2,
  CalendarRange,
} from "lucide-react";
import { Badge, Button, Card, getCardTone, statusToTone } from "./ui";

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

const PALETTE_CYCLE = ["purple", "green", "blue", "orange", "violet", "rose"];

const ElectionCard = ({
  title,
  dateRange,
  description,
  candidates,
  votes,
  status,
  colorIndex = 0,
  onDetails,
  onStatusChange,
  onEdit,
  onDelete,
  onViewReport,
}) => {
  const action = statusActionMeta[status] || statusActionMeta.draft;
  const ActionIcon = action.icon;
  const toneKey = PALETTE_CYCLE[Math.abs(Number(colorIndex) || 0) % PALETTE_CYCLE.length];
  const palette = getCardTone(toneKey);

  return (
    <Card
      interactive
      tone={toneKey}
      className="flex flex-col justify-between text-left"
    >
      <div className="p-5 flex flex-col justify-between gap-5 flex-1">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={`w-9.5 h-9.5 rounded-[11px] flex items-center justify-center shrink-0 ${palette.iconBox}`}
              >
                <CalendarRange className="w-4.5 h-4.5" strokeWidth={2.2} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className={`text-[16px] font-bold leading-snug ${palette.label}`}>
                  {title}
                </h3>
                <p className={`text-[12.5px] font-medium tabular-nums mt-0.5 ${palette.hint}`}>
                  {dateRange}
                </p>
              </div>
            </div>
            <Badge tone={statusToTone(status)}>{statusLabel[status] || status}</Badge>
          </div>

          <p className={`text-[13.5px] leading-relaxed line-clamp-2 ${palette.hint}`}>
            {description}
          </p>
        </div>

        <div className="space-y-4">
          <div
            className={`flex items-center gap-5 text-[12.5px] font-semibold tabular-nums pt-3.5 border-t ${palette.divider} ${palette.hint}`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              <strong className={`font-extrabold ${palette.value}`}>{candidates}</strong>{" "}
              {candidates === 1 ? "candidate" : "candidates"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Vote className="w-3.5 h-3.5" aria-hidden="true" />
              <strong className={`font-extrabold ${palette.value}`}>
                {(votes ?? 0).toLocaleString()}
              </strong>{" "}
              votes
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {onDetails && (
                <Button variant="secondary" size="sm" onClick={onDetails}>
                  Details
                </Button>
              )}
              {onViewReport && status === "ended" && (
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
