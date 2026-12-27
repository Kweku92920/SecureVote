import React from "react";
import {
  Pencil,
  RefreshCw,
  Trash2,
  CheckCircle2,
  Clock,
  MessageSquare,
  AlertCircle,
  Vote,
  LogOut,
} from "lucide-react";
import { Badge, Button, getAccentPalette, statusToTone } from "./ui";

const smsMeta = (smsStatus) => {
  switch (smsStatus) {
    case "sent":
      return { tone: "success", label: "Sent" };
    case "failed":
      return { tone: "danger", label: "Failed" };
    case "not_configured":
      return { tone: "warning", label: "Pending setup" };
    default:
      return { tone: "neutral", label: "Not sent" };
  }
};

const VoterRow = ({
  name,
  phone,
  secretCode,
  status,
  hasVoted,
  accessRevoked,
  hasActiveSession,
  smsStatus,
  smsVerificationCode,
  smsError,
  selected,
  onSelect,
  onRegenerate,
  onRevokeSession,
  revokingSession,
  onSendSms,
  sendingSms,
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
  const sms = smsMeta(smsStatus);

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
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={accessRevoked ? "danger" : statusToTone(status)}>
            {accessRevoked ? (
              <>
                <Clock className="w-3 h-3" aria-hidden="true" />
                Signed off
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
          {hasActiveSession && !accessRevoked && (
            <Badge tone="cyan">Active</Badge>
          )}
        </div>
      </td>
      <td className="py-3.5 px-4 text-left">
        <Badge tone={hasVoted ? "success" : "neutral"}>
          {hasVoted ? (
            <>
              <Vote className="w-3 h-3" aria-hidden="true" />
              Voted
            </>
          ) : (
            "Not voted"
          )}
        </Badge>
      </td>
      <td className="py-3.5 px-4 text-left">
        <div className="flex flex-col items-start gap-0.5" title={smsError || undefined}>
          <Badge tone={sms.tone}>
            {smsStatus === "failed" ? (
              <AlertCircle className="w-3 h-3" aria-hidden="true" />
            ) : smsStatus === "sent" ? (
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            ) : null}
            {sms.label}
          </Badge>
          {smsVerificationCode && (
            <span className="font-mono text-[11px] text-[var(--sv-text-muted)] tabular-nums">
              {smsVerificationCode}
            </span>
          )}
        </div>
      </td>
      <td className="py-3.5 px-4 pr-5 text-right">
        <div className="inline-flex items-center gap-1">
          {onSendSms && hasVoted && (
            <Button
              variant="ghost"
              size="icon"
              disabled={sendingSms}
              onClick={onSendSms}
              title="Send SMS verification"
              aria-label={`Send SMS verification to ${name}`}
              className="h-8.5 w-8.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </Button>
          )}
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
          {onRevokeSession && hasActiveSession && (
            <Button
              variant="ghost"
              size="icon"
              disabled={revokingSession}
              onClick={onRevokeSession}
              title="End active session"
              aria-label={`End active session for ${name}`}
              className="h-8.5 w-8.5"
            >
              <LogOut className="w-3.5 h-3.5" />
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
