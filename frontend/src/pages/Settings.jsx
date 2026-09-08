import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import { api } from '../lib/api';
import { useConfirm } from '../context/ConfirmContext';
import { useTheme } from '../context/ThemeContext';
import AddAdminModal from '../components/AddAdminModal';

const Settings = () => {
  // 1. Administrators State
  const [admins, setAdmins] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [loadingAdmins, setLoadingAdmins] = useState(true);

  // 2. Form Toggles & Preference States
  const [preferences, setPreferences] = useState({
    darkMode: false,
    language: 'English',
    auditLogging: true,
    ipRestriction: false,
    voteConfirmation: true,
  });
  const confirm = useConfirm();
  const { setTheme } = useTheme();

  const fetchAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    try {
      const data = await api.get('/admins');
      setAdmins(data);
    } catch {
      // Don't toast on initial load — maybe no network yet
    } finally {
      setLoadingAdmins(false);
    }
  }, []);

  useEffect(() => {
    fetchAdmins();
  }, [fetchAdmins]);

  useEffect(() => {
    api.get('/settings')
      .then((settings) => {
        setTheme(settings.darkMode ? 'dark' : 'light');
        setPreferences({
          darkMode: settings.darkMode,
          language: settings.language,
          auditLogging: settings.auditLogging,
          ipRestriction: settings.ipRestriction,
          voteConfirmation: settings.voteConfirmation,
        });
      })
      .catch((error) => toast.error(error.message));
  }, [setTheme]);

  const savePreferences = async (nextPreferences) => {
    setPreferences(nextPreferences);
    setTheme(nextPreferences.darkMode ? 'dark' : 'light');
    try {
      await api.put('/settings', nextPreferences);
      toast.success('Settings saved.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  // Toggle helper function
  const handleToggle = (key) => {
    savePreferences({ ...preferences, [key]: !preferences[key] });
  };

  const handleAdminCreated = (admin) => {
    setAdmins((prev) => [admin, ...prev]);
    setShowAddModal(false);
  };

  const handleDeleteAdmin = async (admin) => {
    const confirmed = await confirm({
      title: 'Remove admin?',
      message: `Remove ${admin.name} (${admin.username}) from the system?`,
      confirmText: 'Remove',
      cancelText: 'Cancel',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/admins/${admin.id}`);
      setAdmins((prev) => prev.filter((a) => a.id !== admin.id));
      toast.success(`${admin.name} removed.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  // Danger zone mockup actions
  const handleResetElections = async () => {
    const confirmReset = await confirm({
      title: 'Reset all elections?',
      message: 'This permanently removes election and vote data from the system. Do you want to continue?',
      confirmText: 'Reset Elections',
      cancelText: 'Cancel',
    });
    if (confirmReset) {
      try {
        await api.post('/settings/reset-elections', {});
        toast.success('All election data was reset.');
      } catch (error) {
        toast.error(error.message);
      }
    }
  };

  const handlePurgeLogs = async () => {
    const confirmPurge = await confirm({
      title: 'Purge audit logs?',
      message: 'This deletes all audit history older than 90 days. Do you want to continue?',
      confirmText: 'Purge Logs',
      cancelText: 'Cancel',
    });
    if (confirmPurge) {
      try {
        const result = await api.post('/settings/purge-logs', {});
        toast.success(`${result.deleted} audit logs purged.`);
      } catch (error) {
        toast.error(error.message);
      }
    }
  };

  const getInitial = (name) => {
    return (name || '?').charAt(0).toUpperCase();
  };

  return (
    <div className="space-y-6 text-left max-w-5xl animate-in fade-in duration-200">
      
      {/* Page Header */}
      <div className="border-b border-[#e2e8f0]/40 pb-4">
        <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">Settings</h2>
        <p className="text-[14px] font-medium text-[#64748b] mt-0.5">
          Configure system preferences, administrators, and security options.
        </p>
      </div>

      {/* --- SECTION 1: ADMINISTRATORS --- */}
      <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[#0f172a]">Administrators</h3>
          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#16a34a] hover:bg-[#15803d] text-white font-bold text-[13px] rounded-lg transition-colors shadow-xs"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Add Admin
          </button>
        </div>

        {loadingAdmins ? (
          <div className="text-center py-6 text-[13px] font-semibold text-[#64748b]">Loading administrators…</div>
        ) : admins.length === 0 ? (
          <div className="text-center py-6 text-[13px] font-medium text-[#64748b]">
            No administrators yet. Click "Add Admin" to create one.
          </div>
        ) : (
          admins.map(admin => (
            <div key={admin.id} className="flex items-center gap-3 bg-[#f8fafc] border border-[#e2e8f0]/60 rounded-xl p-4">
              <div className="w-10 h-10 rounded-full bg-[#e8f5e9] text-[#16a34a] font-bold text-[15px] flex items-center justify-center">
                {getInitial(admin.name)}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#334155] text-[14px]">{admin.name}</span>
                  <span className="text-[11px] font-bold px-1.5 py-0.5 bg-[#e8f5e9] text-[#16a34a] rounded-md">
                    • {admin.role}
                  </span>
                </div>
                <p className="text-[12px] font-medium text-[#64748b] mt-0.5">@{admin.username}</p>
              </div>
              <button
                onClick={() => handleDeleteAdmin(admin)}
                className="p-2 rounded-lg text-[#94a3b8] hover:text-[#e53e3e] hover:bg-[#fff5f5] transition-colors"
                title="Remove admin"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          ))
        )}
      </div>

      {/* --- SECTION 2: APPEARANCE --- */}
      <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs space-y-5">
        <h3 className="text-[15px] font-bold text-[#0f172a] border-b border-[#e2e8f0]/50 pb-2">Appearance</h3>
        
        {/* Dark Mode Toggle */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[14px] font-bold text-[#0f172a]">Dark Mode</p>
            <p className="text-[12px] font-medium text-[#64748b]">Switch between light and dark themes</p>
          </div>
          <button 
            onClick={() => handleToggle('darkMode')}
            className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.darkMode ? 'bg-[#16a34a]' : 'bg-[#e2e8f0]'}`}
          >
            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${preferences.darkMode ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* --- SECTION 3: SECURITY --- */}
      <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs space-y-5">
        <h3 className="text-[15px] font-bold text-[#0f172a] border-b border-[#e2e8f0]/50 pb-2">Security</h3>
        
        {/* Audit Logging */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[14px] font-bold text-[#0f172a]">Audit Logging</p>
            <p className="text-[12px] font-medium text-[#64748b]">Log all administrative actions</p>
          </div>
          <button 
            onClick={() => handleToggle('auditLogging')}
            className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.auditLogging ? 'bg-[#16a34a]' : 'bg-[#e2e8f0]'}`}
          >
            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${preferences.auditLogging ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>

        {/* IP Restriction */}
        <div className="flex items-center justify-between pt-1">
          <div>
            <p className="text-[14px] font-bold text-[#0f172a]">IP Restriction</p>
            <p className="text-[12px] font-medium text-[#64748b]">Limit voting access by IP geolocation</p>
          </div>
          <button 
            onClick={() => handleToggle('ipRestriction')}
            className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.ipRestriction ? 'bg-[#16a34a]' : 'bg-[#e2e8f0]'}`}
          >
            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${preferences.ipRestriction ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* --- SECTION 4: VOTING PREFERENCES --- */}
      <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 shadow-xs space-y-5">
        <h3 className="text-[15px] font-bold text-[#0f172a] border-b border-[#e2e8f0]/50 pb-2">Voting Preferences</h3>
        
        {/* Vote Confirmation */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[14px] font-bold text-[#0f172a]">Vote Confirmation</p>
            <p className="text-[12px] font-medium text-[#64748b]">Show confirmation screen before casting vote</p>
          </div>
          <button 
            onClick={() => handleToggle('voteConfirmation')}
            className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.voteConfirmation ? 'bg-[#16a34a]' : 'bg-[#e2e8f0]'}`}
          >
            <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${preferences.voteConfirmation ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* --- SECTION 5: DANGER ZONE --- */}
      <div className="bg-[#fff5f5] border border-[#feb2b2]/60 rounded-2xl p-6 shadow-xs space-y-5">
        <h3 className="text-[15px] font-bold text-[#c53030] border-b border-[#feb2b2]/40 pb-2">Danger Zone</h3>
        
        {/* Reset All Elections */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-[14px] font-bold text-[#c53030]">Reset All Elections</p>
            <p className="text-[12px] font-medium text-[#9b2c2c]">Permanently reset all election data</p>
          </div>
          <button 
            onClick={handleResetElections}
            className="px-4 py-2 bg-[#e53e3e] hover:bg-[#c53030] text-white font-bold text-[13px] rounded-xl transition-colors shadow-xs whitespace-nowrap self-start sm:self-auto"
          >
            Reset All Elections
          </button>
        </div>

        {/* Purge Audit Logs */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-1">
          <div>
            <p className="text-[14px] font-bold text-[#c53030]">Purge Audit Logs</p>
            <p className="text-[12px] font-medium text-[#9b2c2c]">Delete all audit history older than 90 days</p>
          </div>
          <button 
            onClick={handlePurgeLogs}
            className="px-4 py-2 bg-[#e53e3e] hover:bg-[#c53030] text-white font-bold text-[13px] rounded-xl transition-colors shadow-xs whitespace-nowrap self-start sm:self-auto"
          >
            Purge Audit Logs
          </button>
        </div>
      </div>

      {/* Add Admin Modal */}
      {showAddModal && (
        <AddAdminModal
          onClose={() => setShowAddModal(false)}
          onCreated={handleAdminCreated}
        />
      )}
    </div>
  );
};

export default Settings;
