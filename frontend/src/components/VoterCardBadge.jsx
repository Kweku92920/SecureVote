import React from 'react';

const VoterCardBadge = ({ name, secretCode, phone, index }) => {
  // Format matching card numerical indexes: e.g., Card #0001
  const serialString = `Card #${String(index + 1).padStart(4, '0')}`;

  return (
    <div className="relative bg-gradient-to-br from-[#15803d] to-[#166534] rounded-2xl p-5 text-white shadow-md border border-[#14532d] overflow-hidden flex flex-col justify-between min-h-[190px] w-full max-w-[370px] select-none group hover:shadow-lg transition-all print:shadow-none print:border-[#14532d]">
      
      {/* Background Watermark Token Accent Text Layer */}
      <div className="absolute inset-0 flex items-center justify-center text-[54px] font-black text-black/5 tracking-widest uppercase pointer-events-none font-sans select-none">
        SecureVote
      </div>

      {/* Top Meta Line Brand Block */}
      <div className="relative flex items-center gap-2.5 z-10">
        <div className="w-7 h-7 rounded-xl bg-white/15 backdrop-blur-xs flex items-center justify-center border border-white/10">
          <svg className="w-4 h-4 text-[#a3e635]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        </div>
        <div className="text-left">
          <h5 className="text-[12px] font-extrabold tracking-wide uppercase leading-none text-white">SecureVote Election</h5>
          <span className="text-[9px] font-bold text-[#a3e635]/90 tracking-wider uppercase leading-none mt-0.5 block">Official Voter Access Card</span>
        </div>
      </div>

      {/* Center Row Profile Body Credentials Block */}
      <div className="relative z-10 text-left my-3">
        <p className="text-[10px] font-bold text-white/60 uppercase tracking-widest leading-none mb-1">Voter Name</p>
        <h4 className="text-[17px] font-black tracking-tight text-white leading-tight mb-2 truncate">{name}</h4>
        
        <p className="text-[10px] font-bold text-white/60 uppercase tracking-widest leading-none mb-1">Secret Voting Code</p>
        <div className="inline-block bg-black/20 backdrop-blur-xs px-3 py-1 rounded-lg border border-white/10 font-mono text-[12px] font-bold tracking-wider text-[#a3e635]">
          {secretCode}
        </div>
      </div>

      {/* Bottom Footer Data Metrics Alignment Line */}
      <div className="relative z-10 flex items-end justify-between border-t border-white/10 pt-2.5 text-[10px] font-semibold text-white/70">
        <div className="text-left space-y-0.5">
          <p>Phone: <span className="text-white font-bold">{phone}</span></p>
          <p className="text-[9px] text-white/40 font-mono tracking-wide">{serialString} • Keep this card confidential • Do not share your code</p>
        </div>

        {/* Dynamic Graphic Identity Glyph Matrix Representation Box Simulation */}
        <div className="w-9 h-9 bg-white rounded-lg p-1 flex-shrink-0 flex flex-wrap gap-0.5 items-center justify-center opacity-95">
          <div className="w-3 h-3 bg-[#15803d] rounded-xs"></div>
          <div className="w-3 h-3 bg-neutral-800 rounded-xs"></div>
          <div className="w-3 h-3 bg-neutral-800 rounded-xs"></div>
          <div className="w-3 h-3 bg-[#15803d] rounded-xs"></div>
        </div>
      </div>

    </div>
  );
};

export default VoterCardBadge;
