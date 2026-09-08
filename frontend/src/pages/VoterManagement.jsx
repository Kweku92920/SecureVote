import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import VoterRow from '../components/VoterRow';
import AddVoterModal from '../components/AddVoterModal';
import ImportCsvModal from '../components/ImportCsvModal';
import { api } from '../lib/api';
import { useConfirm } from '../context/ConfirmContext';
import { useLanguage } from '../context/LanguageContext';

const VoterManagement = () => {
  const { t } = useLanguage();
  const [filterType, setFilterType] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddVoterOpen, setIsAddVoterOpen] = useState(false);
  const [isImportCsvOpen, setIsImportCsvOpen] = useState(false);
  const [voters, setVoters] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedVoters, setSelectedVoters] = useState([]);
  const confirm = useConfirm();

  const loadVoters = async () => {
    try {
      setIsLoading(true);
      setVoters(await api.get('/voters'));
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVoters();
  }, []);

  const handleAddVoter = async (newVoter) => {
    try {
      const voter = await api.post('/voters', newVoter);
      setVoters((prev) => [voter, ...prev]);
      toast.success('Voter created with a secret code.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleBulkImport = async (importedVoters) => {
    try {
      const created = await api.post('/voters/import', { voters: importedVoters });
      setVoters((prev) => [...created, ...prev.filter((oldVoter) => !created.some((newVoter) => newVoter.id === oldVoter.id))]);
      toast.success(`${created.length} voter records imported.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleRegenerate = async (voterId) => {
    try {
      const updated = await api.patch(`/voters/${voterId}/regenerate`, {});
      setVoters((prev) => prev.map((voter) => voter.id === updated.id ? updated : voter));
      toast.success('Secret code regenerated.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDelete = async (voterId) => {
    const shouldDelete = await confirm({
      title: 'Delete voter?',
      message: 'This will permanently delete the voter record and their access code. Do you want to continue?',
      confirmText: 'Delete Voter',
      cancelText: 'Keep Voter',
    });
    if (!shouldDelete) return;
    try {
      await api.delete(`/voters/${voterId}`);
      setVoters((prev) => prev.filter((voter) => voter.id !== voterId));
      setSelectedVoters((prev) => prev.filter((id) => id !== voterId));
      toast.success('Voter deleted.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const processedVoters = useMemo(() => {
    return voters.filter((voter) => {
      const matchesSearch = voter.name.toLowerCase().includes(searchQuery.toLowerCase()) || voter.phone.includes(searchQuery);
      const matchesTab = filterType === 'all' || voter.status.toLowerCase() === filterType.toLowerCase();
      return matchesSearch && matchesTab;
    });
  }, [voters, searchQuery, filterType]);

  const toggleVoterSelection = (voterId) => {
    setSelectedVoters((current) =>
      current.includes(voterId) ? current.filter((id) => id !== voterId) : [...current, voterId]
    );
  };

  const toggleAllProcessed = () => {
    const processedIds = processedVoters.map((voter) => voter.id);
    const allSelected = processedIds.length > 0 && processedIds.every((id) => selectedVoters.includes(id));
    setSelectedVoters((current) => {
      if (allSelected) return current.filter((id) => !processedIds.includes(id));
      return Array.from(new Set([...current, ...processedIds]));
    });
  };

  const handleBulkDelete = async () => {
    const count = selectedVoters.length;
    if (!count) return;
    const shouldDelete = await confirm({
      title: 'Delete selected voters?',
      message: `This will permanently delete ${count} selected voter record${count === 1 ? '' : 's'}. Do you want to continue?`,
      confirmText: 'Delete Selected',
      cancelText: 'Keep Voters',
    });
    if (!shouldDelete) return;

    try {
      const result = await api.post('/voters/bulk-delete', { ids: selectedVoters });
      setVoters((prev) => prev.filter((voter) => !selectedVoters.includes(voter.id)));
      setSelectedVoters([]);
      toast.success(`${result.deleted} voter records deleted.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const metrics = useMemo(() => {
    return {
      total: voters.length,
      verified: voters.filter(v => v.status === 'Verified').length,
      pending: voters.filter(v => v.status === 'Pending').length
    };
  }, [voters]);

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-left">
        <div>
          <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">{t('voterManagement')}</h2>
          <p className="text-[14px] font-medium text-[#64748b] mt-0.5">{t('manageVoterCredentials')}</p>
        </div>
        <div className="flex items-center flex-wrap gap-2.5">
          <button onClick={() => setIsAddVoterOpen(true)} className="flex items-center gap-1.5 px-4 py-2.5 bg-[#16a34a] hover:bg-[#15803d] text-white rounded-xl font-bold text-[14px] shadow-sm transition-colors">
            <svg className="w-4 h-4 stroke-[2.5]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
            </svg>
            {t('addVoter')}
          </button>
          <button onClick={() => setIsImportCsvOpen(true)} className="flex items-center gap-1.5 px-4 py-2.5 bg-white border border-[#e2e8f0] text-[#334155] hover:bg-[#f8fafc] rounded-xl font-bold text-[14px] shadow-sm transition-colors">
            <svg className="w-4 h-4 text-[#64748b]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            {t('importCsv')}
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md text-left">
          <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
            <svg className="w-4 h-4 text-[#94a3b8]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </span>
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={t('searchVoters')} className="w-full pl-10 pr-4 py-2 bg-white border border-[#e2e8f0] rounded-xl text-[14px] placeholder-[#94a3b8] text-[#334155] focus:outline-none focus:border-[#16a34a] shadow-xs" />
        </div>
        <div className="flex items-center gap-1">
          {['all', 'verified', 'pending'].map((type) => (
            <button key={type} onClick={() => setFilterType(type)} className={`px-4 py-1.5 rounded-lg text-[13px] font-bold transition-all capitalize ${filterType === type ? 'bg-white text-[#0f172a] shadow-xs border border-[#e2e8f0]' : 'text-[#64748b] hover:text-[#334155]'}`}>
              {type}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 text-left shadow-xs"><p className="text-[28px] font-extrabold text-[#0f172a] leading-none mb-1.5">{metrics.total}</p><p className="text-[12px] font-bold text-[#64748b] uppercase tracking-wider">{t('totalVoters')}</p></div>
        <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 text-left shadow-xs"><p className="text-[28px] font-extrabold text-[#16a34a] leading-none mb-1.5">{metrics.verified}</p><p className="text-[12px] font-bold text-[#64748b] uppercase tracking-wider">{t('verified')}</p></div>
        <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 text-left shadow-xs"><p className="text-[28px] font-extrabold text-[#ea580c] leading-none mb-1.5">{metrics.pending}</p><p className="text-[12px] font-bold text-[#64748b] uppercase tracking-wider">{t('pending')}</p></div>
      </div>

      {selectedVoters.length > 0 && (
        <div className="flex items-center justify-between bg-[#f8fafc] border border-[#bbf7d0] rounded-2xl px-5 py-3 text-left">
          <p className="text-[13px] font-bold text-[#334155]">{selectedVoters.length} {t('selectedVoters')}</p>
          <button onClick={handleBulkDelete} className="px-4 py-2 bg-[#dc2626] hover:bg-[#b91c1c] text-white rounded-xl text-[13px] font-bold shadow-sm">
            {t('deleteSelected')}
          </button>
        </div>
      )}

      <div className="bg-white border border-[#e2e8f0] rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto w-full">
          <table className="w-full border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#f8fafc] border-b border-[#e2e8f0] text-left text-[12px] font-bold text-[#475569] uppercase tracking-wider">
                <th className="py-3.5 pl-6 w-12"><input type="checkbox" checked={processedVoters.length > 0 && processedVoters.every((voter) => selectedVoters.includes(voter.id))} onChange={toggleAllProcessed} className="w-4 h-4 text-[#16a34a] border-[#e2e8f0] rounded-md accent-[#16a34a]" /></th>
                <th className="py-3.5 px-4 font-bold">{t('name')}</th>
                <th className="py-3.5 px-4 font-bold">{t('phone')}</th>
                <th className="py-3.5 px-4 font-bold">{t('secretCode')}</th>
                <th className="py-3.5 px-4 font-bold">{t('status')}</th>
                <th className="py-3.5 px-4 pr-6 font-bold">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan="6" className="py-8 text-center text-[#64748b] font-medium">Loading voters...</td></tr>
              ) : processedVoters.map((voter) => (
                <VoterRow
                  key={voter.id}
                  {...voter}
                  selected={selectedVoters.includes(voter.id)}
                  onSelect={() => toggleVoterSelection(voter.id)}
                  onRegenerate={() => handleRegenerate(voter.id)}
                  onDelete={() => handleDelete(voter.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AddVoterModal isOpen={isAddVoterOpen} onClose={() => setIsAddVoterOpen(false)} onAdd={handleAddVoter} />
      <ImportCsvModal isOpen={isImportCsvOpen} onClose={() => setIsImportCsvOpen(false)} onImport={handleBulkImport} />
    </>
  );
};

export default VoterManagement;
