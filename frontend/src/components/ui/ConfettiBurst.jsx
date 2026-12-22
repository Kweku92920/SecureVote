import React, { useMemo } from "react";

const COLORS = ["#4f46e5", "#7c3aed", "#06b6d4", "#10b981", "#f59e0b", "#f97316", "#ec4899"];

export const ConfettiBurst = ({ active = true, count = 34 }) => {
  const pieces = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const spread = (i / Math.max(count - 1, 1)) * 100;
      const drift = (Math.sin(i * 1.9) * 110).toFixed(0);
      const fall = (220 + (i % 5) * 55).toFixed(0);
      const rotate = ((i % 2 === 0 ? 1 : -1) * (280 + (i % 4) * 95)).toFixed(0);
      const delay = ((i % 8) * 45).toFixed(0);
      const duration = (1.55 + (i % 4) * 0.25).toFixed(2);
      const size = i % 3 === 0 ? 10 : i % 2 === 0 ? 8 : 6;
      const shape = i % 3 === 0 ? "rounded-full" : i % 2 === 0 ? "rounded-[2px]" : "rounded-[1px]";
      return {
        id: i,
        left: `${spread}%`,
        color: COLORS[i % COLORS.length],
        size,
        shape,
        style: {
          left: `${spread}%`,
          top: "-12px",
          width: `${size}px`,
          height: i % 3 === 1 ? `${size * 1.7}px` : `${size}px`,
          backgroundColor: COLORS[i % COLORS.length],
          "--sv-cx": `${drift}px`,
          "--sv-cy": `${fall}px`,
          "--sv-cr": `${rotate}deg`,
          "--sv-delay": `${delay}ms`,
          "--sv-cd": `${duration}s`,
        },
      };
    });
  }, [count]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 h-[360px] overflow-hidden z-[90]"
    >
      {pieces.map((piece) => (
        <span
          key={piece.id}
          className={`sv-confetti-piece absolute ${piece.shape}`}
          style={piece.style}
        />
      ))}
    </div>
  );
};

export default ConfettiBurst;
