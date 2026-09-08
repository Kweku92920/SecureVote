import React from 'react';

const StatCard = ({ title, value, label, iconBg, iconColor, svgIcon }) => {
  return (
    <div aria-label={title} className="bg-white border border-[#e2e8f0] rounded-2xl p-6 text-left flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
      <div>
        {/* Dynamic Context Icon wrapper element */}
        <div className={`w-10 h-10 rounded-xl ${iconBg} ${iconColor} flex items-center justify-center mb-4`}>
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d={svgIcon} />
          </svg>
        </div>
        <p className="text-[28px] font-extrabold text-[#0f172a] tracking-tight leading-none mb-2">{value}</p>
      </div>
      <p className="text-[12px] font-semibold text-[#64748b] tracking-wide uppercase">{label}</p>
    </div>
  );
};

export default StatCard;
