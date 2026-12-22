import React, { useMemo } from "react";
import { motion } from "framer-motion";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const RollingDigit = ({ digit }) => {
  const numeric = Number(digit);
  return (
    <span className="relative inline-block h-[1.12em] w-[0.62em] overflow-hidden align-bottom">
      <motion.span
        animate={{ y: `${-numeric * 10}%` }}
        transition={{
          type: "spring",
          stiffness: 170,
          damping: 22,
          mass: 0.7,
        }}
        className="flex flex-col leading-[1.12em]"
      >
        {DIGITS.map((d) => (
          <span key={d} className="block h-[1.12em] text-center">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
};

/**
 * Odometer / slot-machine style rolling counter for live vote counts and percentages.
 */
export const RollingNumber = ({
  value = 0,
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
}) => {
  const formatted = useMemo(() => {
    const num = Number(value) || 0;
    if (decimals > 0) {
      return num.toFixed(decimals);
    }
    return Math.round(num).toLocaleString("en-US");
  }, [value, decimals]);

  const chars = useMemo(() => formatted.split(""), [formatted]);

  return (
    <span
      className={`inline-flex items-baseline tabular-nums leading-[1.12em] ${className}`}
      aria-label={`${prefix}${formatted}${suffix}`}
    >
      {prefix && <span aria-hidden="true">{prefix}</span>}
      {chars.map((char, idx) =>
        /[0-9]/.test(char) ? (
          <RollingDigit key={`${chars.length - idx}`} digit={char} />
        ) : (
          <span key={`sep-${idx}`} aria-hidden="true" className="inline-block">
            {char}
          </span>
        )
      )}
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </span>
  );
};

export default RollingNumber;
