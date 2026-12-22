import React from "react";
import { ShieldCheck } from "lucide-react";
import { getAccentPalette } from "./ui";

const VoterCardBadge = ({ name, secretCode, phone, index = 0 }) => {
  const serialString = `#${String(index + 1).padStart(4, "0")}`;
  const palette = getAccentPalette(index);

  return (
    <article className="bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-[18px] overflow-hidden flex flex-col justify-between min-h-[200px] text-left shadow-[var(--sv-shadow-card)] break-inside-avoid">
      <div className={`h-2 w-full bg-gradient-to-r ${palette.bar}`} aria-hidden="true" />
      <div className="p-5 flex flex-col justify-between gap-5 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-8 h-8 rounded-[10px] bg-gradient-to-br ${palette.bar} text-white flex items-center justify-center shrink-0 shadow-sm`}
            >
              <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13.5px] font-extrabold text-[var(--sv-text)] leading-none">
                SecureVote
              </p>
              <p className="text-[11px] font-semibold text-[var(--sv-text-muted)] mt-1 leading-none">
                Official Voter Pass
              </p>
            </div>
          </div>
          <span className="text-[11.5px] font-mono font-bold text-[var(--sv-text-muted)] tabular-nums">
            {serialString}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-[var(--sv-text-muted)]">Voter name</p>
            <p className="text-[17px] font-extrabold text-[var(--sv-text)] truncate mt-0.5">{name}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-[var(--sv-text-muted)]">One-time access code</p>
            <p
              className={`mt-1 inline-block px-3 py-1.5 rounded-[10px] border font-mono text-[14px] font-bold tracking-wider tabular-nums ${palette.softBg} ${palette.softText} ${palette.border}`}
            >
              {secretCode}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--sv-border)] flex items-center justify-between text-[11.5px] font-semibold text-[var(--sv-text-muted)]">
          <span className="tabular-nums">{phone}</span>
          <span>Keep confidential</span>
        </div>
      </div>
    </article>
  );
};

export default VoterCardBadge;
