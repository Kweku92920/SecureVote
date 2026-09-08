import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import ElectionCard from '../components/ElectionCard';
import CreateElectionModal from '../components/CreateElectionModal';
import { api, formatDateRange } from '../lib/api';
import { useConfirm } from '../context/ConfirmContext';

const nextStatus = {
  active: 'paused',
  paused: 'ended',
  ended: 'active',
  draft: 'active',
};

const ElectionsManagement = () => {
  const [currentFilter, setCurrentFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [electionsDataset, setElectionsDataset] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const confirm = useConfirm();

  const loadElections = async () => {
    try {
      setIsLoading(true);
      setElectionsDataset(await api.get('/elections'));
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadElections();
  }, []);

  const filterTabs = ['all', 'active', 'paused', 'ended', 'draft'];

  const filteredDataList = useMemo(() => {
    return currentFilter === 'all'
      ? electionsDataset
      : electionsDataset.filter(item => item.status === currentFilter);
  }, [currentFilter, electionsDataset]);

  const handleCreateElection = async (newElection) => {
    try {
      const created = await api.post('/elections', newElection);
      setElectionsDataset((current) => [created, ...current]);
      toast.success('Election created.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleStatusChange = async (election) => {
    try {
      const updated = await api.patch(`/elections/${election.id}/status`, { status: nextStatus[election.status] });
      setElectionsDataset((current) => current.map((item) => item.id === updated.id ? updated : item));
      toast.success(`Election marked ${updated.status}.`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDelete = async (electionId) => {
    const shouldDelete = await confirm({
      title: 'Delete election?',
      message: 'This will permanently delete the election and all votes connected to it. Do you want to continue?',
      confirmText: 'Delete Election',
      cancelText: 'Keep Election',
    });
    if (!shouldDelete) return;
    try {
      await api.delete(`/elections/${electionId}`);
      setElectionsDataset((current) => current.filter((item) => item.id !== electionId));
      toast.success('Election deleted.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <>
      <div className="flex items-center justify-between text-left">
        <div>
          <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">Elections</h2>
          <p className="text-[14px] font-medium text-[#64748b] mt-0.5">Create and manage all elections in the system.</p>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 bg-[#16a34a] hover:bg-[#15803d] text-white rounded-xl font-bold text-[14px] shadow-sm transition-colors"
        >
          <svg className="w-4 h-4 stroke-[3]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          New Election
        </button>
      </div>

      <div className="flex items-center gap-1.5 border-b border-[#e2e8f0]/40 pb-1 text-left">
        {filterTabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setCurrentFilter(tab)}
            className={`px-4 py-2 rounded-xl text-[13px] font-bold transition-all capitalize ${
              currentFilter === tab ? 'bg-white text-[#0f172a] shadow-xs border border-[#e2e8f0]' : 'text-[#64748b] hover:text-[#334155]'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="bg-white border border-[#e2e8f0] rounded-2xl p-12 text-center text-[#64748b] font-medium text-[14px]">Loading elections...</div>
      ) : filteredDataList.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDataList.map((election) => (
            <ElectionCard
              key={election.id}
              title={election.title}
              dateRange={formatDateRange(election.startTime, election.endTime)}
              description={election.description}
              candidates={election.candidatesCount}
              votes={election.votes}
              status={election.status}
              onStatusChange={() => handleStatusChange(election)}
              onDelete={() => handleDelete(election.id)}
            />
          ))}
        </div>
      ) : (
        <div className="bg-white border border-[#e2e8f0] rounded-2xl p-12 text-center text-[#64748b] font-medium text-[14px]">
          No elections found matching the selected state category filter query.
        </div>
      )}

      <CreateElectionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCreate={handleCreateElection}
      />
    </>
  );
};

export default ElectionsManagement;
