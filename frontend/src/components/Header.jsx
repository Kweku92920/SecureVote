import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';

const Header = ({ title = "Dashboard", user, onLogout, onMenuToggle }) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const { t } = useLanguage();

  return (
    <header className="h-16 bg-white border-b border-[#e2e8f0] fixed top-0 right-0 left-0 lg:left-64 z-40 flex items-center justify-between px-4 sm:px-6 lg:px-8 shadow-xs">
      
      {/* LEFT SECTION: Hamburger Trigger + Current Route Dynamic Title */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Mobile Hamburger Menu Toggle Action Trigger */}
        <button 
          onClick={onMenuToggle}
          className="lg:hidden p-2 -ml-1 rounded-xl text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-all focus:outline-none"
          aria-label="Open navigation menu"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Scaled-down route page header label */}
        <h1 className="text-[14px] sm:text-[15px] font-bold text-[#0f172a] truncate font-heading">
          {title}
        </h1>
      </div>

      {/* RIGHT SECTION: Global Utilities Action Controls */}
      <div className="flex items-center gap-3 sm:gap-5 shrink-0">
        
        

        {/* Visual Content Segmenter Line Splitter */}
        <div className="w-[1px] h-5 bg-[#e2e8f0]" />

        {/*Account Configuration Management Profile Control */}
        <div className="relative">
          <button 
            onClick={() => setProfileOpen(!profileOpen)}
            className="flex items-center gap-2 sm:gap-3 cursor-pointer group focus:outline-none"
          >
            {/* User Initials Badge Avatar Layout */}
            <div className="w-8 h-8 rounded-full bg-[#16a34a] text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-sm transition-transform duration-150 group-hover:scale-105">
              {(user?.name || 'Election Administrator').charAt(0)}
            </div>
            
            {/* Identity Details Meta Content - Hidden on phones, visible starting at small (sm) breakpoints */}
            <div className="text-left hidden sm:block max-w-[120px] lg:max-w-[180px]">
              <p className="text-[13px] font-bold text-[#0f172a] leading-none truncate mb-0.5">
                {user?.name || 'Election Administrator'}
              </p>
              <p className="text-[11px] font-medium text-[#64748b] leading-none truncate">
                @{user?.username || 'system_admin'}
              </p>
            </div>
            
            <svg className="w-3.5 h-3.5 text-[#94a3b8] group-hover:text-[#475569] transition-colors shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          
          {profileOpen && (
            <div className="absolute right-0 mt-3 w-64 bg-white border border-[#e2e8f0] rounded-xl shadow-lg overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="p-4 border-b border-[#e2e8f0] bg-[#f8fafc]">
                <p className="text-[10px] uppercase tracking-wider font-extrabold text-[#94a3b8]">{t('profile')}</p>
                <p className="text-[14px] font-extrabold text-[#0f172a] mt-1 truncate">{user?.name || 'Election Administrator'}</p>
                <p className="text-[12px] font-medium text-[#64748b] truncate">@{user?.username || 'system_admin'}</p>
              </div>
              <button 
                onClick={onLogout} 
                className="w-full text-left px-4 py-3.5 text-[13px] font-bold text-[#991b1b] bg-white hover:bg-[#fef2f2] transition-colors"
              >
                {t('signOut')}
              </button>
            </div>
          )}
        </div>

      </div>
    </header>
  );
};

export default Header;
