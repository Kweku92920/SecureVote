import React from "react";
import { getAccentPalette } from "./ui";
import BrandLogo from "./BrandLogo";
import { useLanguage } from "../context/LanguageContext";

const VoterCardBadge = ({ name, secretCode, phone, index = 0 }) => {
  const { t } = useLanguage();
  const serialString = `#${String(index + 1).padStart(4, "0")}`;
  const palette = getAccentPalette(index);

  return (
    <article
      className={`border-[1.5px] rounded-[18px] overflow-hidden flex flex-col justify-between min-h-[200px] text-left shadow-[var(--sv-shadow-card)] break-inside-avoid ${palette.softBg} ${palette.border}`}
    >
      <div className="p-5 flex flex-col justify-between gap-5 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <div>
              <p className={`text-[13.5px] font-extrabold leading-none ${palette.label}`}>
                SecureVote
              </p>
              <p className={`text-[11px] font-semibold mt-1 leading-none ${palette.hint}`}>
                {t("officialVoterPass")}
              </p>
            </div>
          </div>
          <span className={`text-[11.5px] font-mono font-bold tabular-nums ${palette.softText}`}>
            {serialString}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <p className={`text-[11px] font-semibold ${palette.hint}`}>{t("voterNameLabel")}</p>
            <p className={`text-[17px] font-extrabold truncate mt-0.5 ${palette.label}`}>{name}</p>
          </div>
          <div>
            <p className={`text-[11px] font-semibold ${palette.hint}`}>{t("oneTimeAccessCode")}</p>
            <p
              className={`mt-1 inline-block px-3 py-1.5 rounded-[10px] border-[1.5px] bg-white/80 dark:bg-black/25 font-mono text-[14px] font-bold tracking-wider tabular-nums break-all sm:break-normal max-w-full ${palette.softText} ${palette.border}`}
            >
              {secretCode}
            </p>
          </div>
        </div>

        <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold ${palette.divider} ${palette.hint}`}>
          <span className="tabular-nums">{phone}</span>
          <span>{t("keepConfidential")}</span>
        </div>
      </div>
    </article>
  );
};

export default VoterCardBadge;
