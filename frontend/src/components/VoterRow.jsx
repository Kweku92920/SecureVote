import React from "react";
import { Pencil, RefreshCw, Trash2, CheckCircle2, Clock } from "lucide-react";
import { Badge, Button, getAccentPalette, statusToTone } from "./ui";

const VoterRow = ({
  name,
  phone,
  secretCode,
  status,
  accessRevoked,
  selected,
  onSelect,
  onRegenerate,
  onEdit,
  onDelete,
  rowIndex = 0,
}) => {
  const palette = getAccentPalette(rowIndex);
  const initials = String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <tr className="border-b border-[var(--sv-border)] last:border-b-0 hover:bg-[var(--sv-surface-hover)] transition-colors duration-100">
      <td className="py-3.5 pl-5 w-11">
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          aria-label={`Select ${name}`}
          className="w-4 h-4 rounded-[5px] border-[var(--sv-border-strong)] accent-indigo-600 cursor-pointer"
        />
      </td>
      <td className="py-3.5 px-4 text-left">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`w-8 h-8 rounded-[10px] bg-gradient-to-br ${palette.avatar} text-white flex items-center justify-center text-[11px] font-bold shrink-0 select-none shadow-sm`}
          >
            {initials}
          </span>
          <span className="text-[14px] font-semibold text-[var(--sv-text)] truncate">{name}</span>
        </div>
      </td>
      <td className="py-3.5 px-4 text-left text-[13px] font-medium text-[var(--sv-text-secondary)] tabular-nums whitespace-nowrap">
        {phone}
      </td>
      <td className="py-3.5 px-4 text-left">
        <span
          className={`inline-block font-mono text-[12.5px] font-semibold px-2.5 py-0.5 rounded-[8px] tracking-tight tabular-nums whitespace-nowrap ${
            accessRevoked
              ? "bg-[var(--sv-danger-soft)] text-[var(--sv-danger-text)] line-through"
              : "bg-[var(--sv-surface-subtle)] text-[var(--sv-text)]"
          }`}
        >
          {secretCode}
        </span>
      </td>
      <td className="py-3.5 px-4 text-left">
        <Badge tone={accessRevoked ? "danger" : statusToTone(status)}>
          {accessRevoked ? (
            <>
              <Clock className="w-3 h-3" aria-hidden="true" />
              Retired
            </>
          ) : status === "Verified" ? (
            <>
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              Verified
            </>
          ) : (
            <>
              <Clock className="w-3 h-3" aria-hidden="true" />
              Pending
            </>
          )}
        </Badge>
      </td>
      <td className="py-3.5 px-4 pr-5 text-right">
        <div className="inline-flex items-center gap-1">
          {onEdit && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onEdit}
              title="Edit voter"
              aria-label={`Edit ${name}`}
              className="h-8.5 w-8.5"
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={onRegenerate}
            title="Regenerate access code"
            aria-label={`Regenerate access code for ${name}`}
            className="h-8.5 w-8.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          {onDelete && (
            <Button
              variant="dangerGhost"
              size="icon"
              onClick={onDelete}
              title="Delete voter"
              aria-label={`Delete ${name}`}
              className="h-8.5 w-8.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
};

export default VoterRow;
