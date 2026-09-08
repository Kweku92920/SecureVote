import React from 'react';

const ElectionCard = ({ title, dateRange, description, candidates, votes, status, onStatusChange, onDelete }) => {
  // Map design badges explicitly based on state values
  const statusStyles = {
    active: 'bg-[#ecfdf5] text-[#15803d]',
    paused: 'bg-[#fff7ed] text-[#c2410c]',
    ended: 'bg-[#f1f5f9] text-[#475569]',
    draft: 'bg-[#eff6ff] text-[#1d4ed8]',
  };

  const statusActionLabels = {
    active: 'Pause',
    paused: 'End',
    ended: 'Restart',
    draft: 'Start'
  };

  return (
    <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 text-left flex flex-col justify-between shadow-sm hover:shadow-md transition-all">
      <div>
        {/* Card Header Line */}
        <div className="flex items-start justify-between gap-2 mb-1">
          <h4 className="text-[15px] font-bold text-[#0f172a] leading-tight max-w-[80%]">{title}</h4>
          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize tracking-wide ${statusStyles[status] || statusStyles.draft}`}>
            {status}
          </span>
        </div>

        {/* Timestamp */}
        <p className="text-[12px] font-medium text-[#94a3b8] mb-3">{dateRange}</p>

        {/* Excerpt Body Paragraph */}
        <p className="text-[13px] font-medium text-[#475569] leading-relaxed mb-4 line-clamp-2">
          {description}
        </p>
      </div>

      <div>
        {/* Telemetry Counter Rows */}
        <div className="flex items-center gap-4 text-[12px] font-semibold text-[#64748b] border-b border-[#f1f5f9] pb-4 mb-3.5">
          <div className="flex items-center gap-1.5">
            <svg className="w-4 h-4 text-[#94a3b8]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          <span>{candidates} Candidates</span>
          </div>
          <div className="flex items-center gap-1.5">
            <svg className="w-4 h-4 text-[#94a3b8]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{votes.toLocaleString()} Votes Cast</span>
          </div>
        </div>

        {/* Footer Navigation Buttons Row */}
        <div className="flex items-center justify-between text-[13px] font-bold">
          <button className="text-[#16a34a] hover:text-[#15803d] transition-colors">Details</button>
          <button onClick={onStatusChange} className="text-[#475569] hover:text-[#0f172a] transition-colors">{statusActionLabels[status]}</button>
          <button onClick={onDelete} className="text-[#94a3b8] hover:text-[#ef4444] transition-colors p-1 rounded-lg hover:bg-[#fef2f2]">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ElectionCard;
