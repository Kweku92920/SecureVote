import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { useLanguage } from '../context/LanguageContext';
import useTimer from '../hooks/useTimer';
import { api } from '../lib/api';

const VoterDashboard = ({ user, onLogout }) => {
  const { language, setLanguage, languages, t } = useLanguage();
  const [positions, setPositions] = useState([]);
  const [selectedCandidates, setSelectedCandidates] = useState({});
  const [profileOpen, setProfileOpen] = useState(false);
  const [ballotOpen, setBallotOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [isVoting, setIsVoting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(false);

  const voterId = user?.id;
  const sessionExpiresAt = user?.sessionExpiresAt;

  const loadPositions = useCallback(async () => {
    if (!voterId) return;
    try {
      setPositions(await api.get(`/positions/active?voterId=${encodeURIComponent(voterId)}`));
    } catch (error) {
      toast.error(error.message);
    }
  }, [voterId]);

  useEffect(() => {
    loadPositions();
  }, [loadPositions]);

  const pendingPositions = useMemo(
    () => positions.filter((position) => !position.hasVoted),
    [positions]
  );

  const ballotComplete = useMemo(
    () =>
      pendingPositions.length > 0 &&
      pendingPositions.every((position) => Boolean(selectedCandidates[position.positionId])),
    [pendingPositions, selectedCandidates]
  );

  const submitBallot = useCallback(
    async ({ auto = false } = {}) => {
      if (!voterId || isVoting || sessionLocked) return;

      const votes = pendingPositions.map((position) => ({
        positionId: position.positionId,
        candidateId: selectedCandidates[position.positionId],
      }));

      if (!votes.length) {
        if (!auto) toast.error('No active positions are available to vote on.');
        return;
      }

      const missing = pendingPositions.filter((position) => !selectedCandidates[position.positionId]);
      if (missing.length) {
        if (auto) {
          setSessionLocked(true);
          toast.error('Session expired before your ballot was complete. Voting is locked.');
          if (typeof onLogout === 'function') onLogout();
        } else {
          toast.error(`Select a candidate for: ${missing.map((p) => p.title).join(', ')}`);
        }
        return;
      }

      try {
        setIsVoting(true);
        await api.post('/ballots/submit', {
          voterId,
          votes,
          revokeAfterSubmit: true,
        });
        toast.success(
          auto
            ? 'Session ended — your completed ballot was submitted automatically.'
            : 'Your full ballot was cast securely. Your access code has been retired.'
        );
        setBallotOpen(false);
        setShowConfirm(false);
        if (typeof onLogout === 'function') onLogout();
      } catch (error) {
        if (auto) {
          setSessionLocked(true);
          toast.error('Session expired. Your ballot could not be submitted.');
          if (typeof onLogout === 'function') onLogout();
        } else {
          toast.error(error.message);
        }
      } finally {
        setIsVoting(false);
      }
    },
    [voterId, isVoting, sessionLocked, pendingPositions, selectedCandidates, onLogout]
  );

  const handleSessionExpire = useCallback(() => {
    if (ballotComplete) {
      submitBallot({ auto: true });
      return;
    }
    setSessionLocked(true);
    toast.error('Voting session expired. Your access has been locked.');
    if (typeof onLogout === 'function') onLogout();
  }, [ballotComplete, submitBallot, onLogout]);

  const { formatted, isExpired, isLocked } = useTimer(sessionExpiresAt, {
    enabled: Boolean(sessionExpiresAt) && !sessionLocked,
    onExpire: handleSessionExpire,
  });

  const openBallot = () => {
    if (sessionLocked || isExpired) {
      toast.error('Your voting session has expired.');
      return;
    }
    setSelectedCandidates((current) => {
      const next = { ...current };
      return next;
    });
    setCurrentStep(0);
    setBallotOpen(true);
  };

  const currentPosition = pendingPositions[currentStep] || null;
  const currentSelection = currentPosition ? selectedCandidates[currentPosition.positionId] : '';
  const canAdvance = Boolean(currentSelection);
  const isLastStep = currentStep >= pendingPositions.length - 1;

  const selectedSummary = useMemo(
    () =>
      pendingPositions.map((position) => {
        const candidate = (position.candidates || []).find(
          (item) => item.id === selectedCandidates[position.positionId]
        );
        return { position, candidate };
      }),
    [pendingPositions, selectedCandidates]
  );

  return (
    <div className="min-h-screen bg-[#f8fafc] font-sans p-4 sm:p-6 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6 text-left animate-in fade-in duration-200">
        <div className="flex justify-between items-center gap-4">
          <div className="flex items-center">
            <div className="w-25 h-25 flex items-center justify-center shrink-0 rounded-xl p-1.5]/80">
            <img 
              src="/Logo.png" 
              alt="SecureVote Logo" 
              className="w-full h-full object-contain" 
            />
          </div>
          </div>
          <div className="flex items-center gap-3">
            {sessionExpiresAt && (
              <div
                className={`px-3 py-2 rounded-xl border text-[12px] font-bold tabular-nums ${
                  isLocked || isExpired
                    ? 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
                    : 'bg-white border-[#e2e8f0] text-[#0f172a]'
                }`}
              >
                Session {isLocked || isExpired ? 'expired' : formatted}
              </div>
            )}
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className="px-3 py-2 bg-white border border-[#e2e8f0] rounded-xl text-[13px] font-bold text-[#475569] focus:outline-none focus:border-[#16a34a]"
              aria-label={t('language')}
            >
              {languages.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </select>
            <div className="relative">
              <button
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center gap-2 bg-white border border-[#e2e8f0] rounded-xl px-3 py-2 hover:bg-[#f8fafc]"
              >
                <span className="w-8 h-8 rounded-full bg-[#16a34a] text-white flex items-center justify-center font-bold text-sm">
                  {user.name.charAt(0)}
                </span>
                <span className="hidden sm:block text-[13px] font-bold text-[#0f172a]">{user.name}</span>
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-3 w-64 bg-white border border-[#e2e8f0] rounded-xl shadow-lg overflow-hidden z-20">
                  <div className="p-4 border-b border-[#e2e8f0]">
                    <p className="text-[11px] uppercase tracking-wider font-bold text-[#94a3b8]">{t('profile')}</p>
                    <p className="text-[14px] font-extrabold text-[#0f172a] mt-1">{user.name}</p>
                    <p className="text-[12px] font-medium text-[#64748b]">{user.phone}</p>
                  </div>
                  <button
                    onClick={onLogout}
                    className="w-full text-left px-4 py-3 text-[13px] font-bold text-[#991b1b] hover:bg-[#fef2f2]"
                  >
                    {t('signOut')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-[#16a34a] rounded-2xl p-6 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xs">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              {t('welcome')}, {user.name}
            </h2>
            <p className="text-[14px] text-emerald-100/90 font-medium mt-0.5">
              Complete every active position on one ballot. Partial submissions are rejected.
            </p>
          </div>
          <div className="bg-black/15 border border-white/10 rounded-xl px-4 py-2.5 flex items-center gap-3 self-start sm:self-auto min-w-[180px]">
            <div>
              <p className="text-[10px] uppercase font-bold tracking-wider text-emerald-200/80 leading-none">Positions</p>
              <p className="text-[14px] font-bold text-white mt-0.5">
                {pendingPositions.length} of {positions.length} remaining
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#e2e8f0]/40 pb-2">
            <h3 className="text-[16px] font-bold text-[#0f172a]">{t('activeElections')}</h3>
            {pendingPositions.length > 0 && (
              <button
                onClick={openBallot}
                disabled={sessionLocked || isExpired}
                className="px-5 py-2.5 bg-[#16a34a] hover:bg-[#15803d] disabled:bg-neutral-300 text-white text-[13px] font-bold rounded-xl transition-colors shadow-xs"
              >
                Open full ballot
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {positions.map((position) => (
              <div
                key={position.positionId}
                className="bg-white border border-[#e2e8f0] rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-[#0f172a] text-[15px]">{position.title}</h4>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wide ${
                        position.hasVoted ? 'bg-neutral-100 text-neutral-600' : 'bg-[#ecfdf5] text-[#15803d]'
                      }`}
                    >
                      {position.hasVoted ? 'Completed' : 'Active'}
                    </span>
                  </div>
                  <p className="text-[13px] text-[#475569] font-medium leading-relaxed pt-1 line-clamp-3">
                    {position.description}
                  </p>
                  <p className="text-[12px] text-[#64748b] font-semibold">
                    {(position.candidates || []).length} candidates
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {ballotOpen && (
        <div className="fixed inset-0 z-[100] bg-[#0f172a]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overscroll-contain">
          <div className="w-full max-w-5xl max-h-[min(720px,calc(100vh-2rem))] bg-white rounded-2xl border border-[#e2e8f0] shadow-xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-[#e2e8f0] flex items-center justify-between gap-4">
              <div>
                <h3 className="text-[18px] font-extrabold text-[#0f172a]">Full ballot</h3>
                <p className="text-[13px] font-medium text-[#64748b] mt-0.5">
                  Step {Math.min(currentStep + 1, pendingPositions.length)} of {pendingPositions.length}
                </p>
              </div>
              <div className="text-[13px] font-bold text-[#991b1b] tabular-nums">{formatted}</div>
            </div>

            <div className="px-4 sm:px-6 pt-4">
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(pendingPositions.length, 1)}, minmax(0, 1fr))` }}>
                {pendingPositions.map((position, index) => (
                  <div
                    key={position.positionId}
                    className={`h-2 rounded-full ${
                      index < currentStep || selectedCandidates[position.positionId]
                        ? 'bg-[#16a34a]'
                        : index === currentStep
                          ? 'bg-[#86efac]'
                          : 'bg-[#e2e8f0]'
                    }`}
                    aria-label={position.title}
                  />
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-6 space-y-6 overflow-y-auto flex-1 min-h-0">
              {currentPosition && (
                <section key={currentPosition.positionId} className="space-y-3">
                  <h4 className="text-[15px] font-extrabold text-[#0f172a]">{currentPosition.title}</h4>
                  <p className="text-[13px] text-[#64748b] font-medium">{currentPosition.description}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(currentPosition.candidates || []).map((candidate) => {
                      const selected = selectedCandidates[currentPosition.positionId] === candidate.id;
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() =>
                            setSelectedCandidates((current) => ({
                              ...current,
                              [currentPosition.positionId]: candidate.id,
                            }))
                          }
                          className={`text-left rounded-2xl border p-4 transition-all ${
                            selected
                              ? 'border-[#16a34a] ring-4 ring-[#bbf7d0] bg-[#f0fdf4]'
                              : 'border-[#e2e8f0] bg-white hover:border-[#86efac] hover:bg-[#f8fafc]'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-10 h-10 rounded-xl ${candidate.color || 'bg-[#16a34a]'} text-white flex items-center justify-center font-black shrink-0`}
                            >
                              {candidate.photoUrl ? (
                                <img src={candidate.photoUrl} alt="" className="w-full h-full rounded-xl object-cover" />
                              ) : (
                                candidate.name.charAt(0)
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-extrabold text-[#0f172a] truncate">{candidate.name}</p>
                              <p className="text-[12px] font-bold text-[#64748b]">{candidate.party}</p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            <div className="px-4 sm:px-6 py-4 border-t border-[#e2e8f0] bg-[#f8fafc] flex flex-col-reverse sm:flex-row justify-between gap-3 shrink-0">
              <button
                onClick={() => setBallotOpen(false)}
                type="button"
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-white border border-[#e2e8f0] text-[#475569] text-[13px] font-bold hover:bg-[#f1f5f9]"
              >
                {t('cancel')}
              </button>
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => setCurrentStep((step) => Math.max(step - 1, 0))}
                  disabled={currentStep === 0}
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-white border border-[#e2e8f0] text-[#475569] text-[13px] font-bold hover:bg-[#f1f5f9] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!canAdvance) return;
                    if (isLastStep) setShowConfirm(true);
                    else setCurrentStep((step) => step + 1);
                  }}
                  disabled={isVoting || !canAdvance}
                  className="w-full sm:w-auto px-5 py-2 rounded-xl bg-[#16a34a] hover:bg-[#15803d] disabled:bg-neutral-300 text-white text-[13px] font-bold"
                >
                  {isLastStep ? (isVoting ? t('castingVote') : 'Review ballot') : 'Next position'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showConfirm && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl p-6 sm:p-8 max-w-lg w-full text-left mx-2 border border-[#e2e8f0]">
            <h2 className="text-lg sm:text-xl font-bold mb-3 text-[#0f172a]">Confirm full ballot</h2>
            <p className="mb-4 text-[#475569] text-[14px]">
              You must vote on every active position. Your secret code will be retired after submission.
            </p>
            <ul className="mb-6 space-y-2 max-h-48 overflow-y-auto">
              {selectedSummary.map(({ position, candidate }) => (
                <li key={position.positionId} className="text-[13px]">
                  <span className="font-bold text-[#64748b]">{position.title}:</span>{' '}
                  <span className="font-extrabold text-[#16a34a]">{candidate?.name || '—'}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-neutral-100 text-[#475569] font-bold hover:bg-neutral-200 text-[13px]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirm(false);
                  submitBallot();
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#16a34a] text-white font-bold hover:bg-[#15803d] text-[13px]"
              >
                Confirm ballot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VoterDashboard;
