import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { languages, useLanguage } from '../context/LanguageContext';
import { api } from '../lib/api';

const SecureVoteLogin = ({ onLogin, mode = 'voter' }) => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();
  const [secretCode, setSecretCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const dropdownRef = useRef(null);
  const isAdminMode = mode === 'admin';
  const isVoterMode = mode === 'voter';

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const response = isAdminMode
        ? await api.post('/auth/admin', { username, password })
        : await api.post('/auth/voter', { secretCode });

      onLogin(response.user);
      toast.success(isAdminMode ? 'Administrator signed in.' : 'Voter access verified.');
      navigate(isAdminMode ? '/admin' : '/voter');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_#f8fafc,_#eef4f2_60%,_#e8f2eb)] font-sans flex flex-col items-center justify-center p-4 relative">
      <div className="w-full max-w-[460px] flex flex-col items-center text-center">
        <div className="mb-5 rounded-full border border-[#dce9e1] bg-white/80 p-3 shadow-sm backdrop-blur">
          <img src="/Logo.png" alt="SecureVote Logo" className="h-10 w-auto object-contain" />
        </div>

        <p className="text-sm text-[#64748b] font-medium mb-6">Secure Digital Election Platform</p>

        <div className="relative mb-6" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#64748b] hover:text-[#334155] transition-all bg-white px-3 py-1.5 rounded-lg border border-[#e2e8f0] shadow-sm select-none"
          >
            <svg className="w-4 h-4 text-[#94a3b8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
            </svg>
            <span>{language}</span>
            <svg className={`w-3 h-3 text-[#94a3b8] transition-transform duration-200 ${isLangMenuOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {isLangMenuOpen && (
            <div className="absolute left-1/2 -translate-x-1/2 mt-2 w-56 bg-white border border-[#e2e8f0] rounded-xl shadow-lg py-1.5 z-50 max-h-64 overflow-y-auto">
              {languages.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => {
                    setLanguage(lang.code);
                    setIsLangMenuOpen(false);
                  }}
                  className={`w-full text-left px-4 py-2 text-sm transition-colors flex justify-between items-center ${
                    language === lang.code ? 'bg-[#f1f5f9] text-[#0f172a] font-bold' : 'text-[#475569] hover:bg-[#f8fafc]'
                  }`}
                >
                  <span className={`${lang.code === 'AR' ? 'text-right w-full pr-2' : ''}`}>{lang.name}</span>
                  <span className="text-[10px] text-[#94a3b8] uppercase font-mono tracking-wider ml-2 flex-shrink-0">{lang.code}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="w-full rounded-3xl border border-[#e2e8f0] bg-white p-7 shadow-[0_20px_60px_-20px_rgba(15,23,42,0.25)] text-left">
          <div className="mb-6 rounded-2xl bg-[#f7fbf8] p-4 border border-[#e3f0e7]">
            <h1 className="text-2xl font-bold text-[#0f172a] mb-1">
              {isAdminMode ? 'Admin Sign In' : 'Voter Sign In'}
            </h1>
            <p className="text-sm text-[#64748b] leading-6">
              {isAdminMode
                ? 'Use your administrator credentials to manage elections.'
                : 'Use your secret code to access your voting dashboard.'}
            </p>
          </div>

          <form className="w-full text-left" onSubmit={handleSubmit}>
            {isAdminMode ? (
              <div className="space-y-4 mb-5">
                <div>
                  <label className="block text-sm font-bold text-[#334155] mb-2">{t('username')}</label>
                  <input
                    type="text"
                    placeholder="Enter admin username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-4 py-3 bg-[#f8fafc] border border-[#e2e8f0] rounded-xl text-[15px] placeholder-[#94a3b8] text-[#334155] focus:outline-none focus:border-[#2da44e] focus:ring-2 focus:ring-[#dff5e5] transition-all shadow-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-[#334155] mb-2">{t('password')}</label>
                  <input
                    type="password"
                    placeholder="********"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-4 py-3 bg-[#f8fafc] border border-[#e2e8f0] rounded-xl text-[15px] placeholder-[#94a3b8] text-[#334155] focus:outline-none focus:border-[#2da44e] focus:ring-2 focus:ring-[#dff5e5] transition-all shadow-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="mb-5">
                <label className="block text-sm font-bold text-[#334155] mb-2">{t('secretCode')}</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-[#94a3b8]">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. VOT-7X9K-2M4P"
                    value={secretCode}
                    onChange={(e) => setSecretCode(e.target.value)}
                    className="w-full pl-11 pr-4 py-3 bg-[#f8fafc] border border-[#e2e8f0] rounded-xl text-[15px] placeholder-[#94a3b8] text-[#334155] focus:outline-none focus:border-[#2da44e] focus:ring-2 focus:ring-[#dff5e5] transition-all shadow-sm"
                  />
                </div>
                <p className="text-xs text-[#94a3b8] mt-2 font-medium leading-relaxed">
                  Your admin will provide you with a secret code to access the system.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#1e7e34] hover:bg-[#19692c] disabled:bg-[#86a891] text-white font-bold py-3.5 rounded-xl transition-all text-[16px] shadow-sm hover:shadow-md"
            >
              <span className="inline-flex items-center justify-center gap-2">
                {isSubmitting && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
                {isSubmitting ? t('signingIn') : t('signIn')}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default SecureVoteLogin;
