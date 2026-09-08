import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import StatCard from '../components/StatCard';
import { api } from '../lib/api';

const AdminDashboard = () => {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    api.get('/dashboard')
      .then(setDashboard)
      .catch((error) => toast.error(error.message));
  }, []);

  const stats = useMemo(() => {
    const values = dashboard?.stats || {};
    return [
      { title: 'Active Elections', value: values.activeElections ?? 0, label: 'Active Elections', iconBg: 'bg-[#f0fdf4]', iconColor: 'text-[#16a34a]', svgIcon: 'M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z' },
      { title: 'Total Votes Cast', value: (values.totalVotes ?? 0).toLocaleString(), label: 'Total Votes Cast', iconBg: 'bg-[#f0fdf4]', iconColor: 'text-[#16a34a]', svgIcon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' },
      { title: 'Registered Voters', value: values.registeredVoters ?? 0, label: 'Registered Voters', iconBg: 'bg-[#eff6ff]', iconColor: 'text-[#2563eb]', svgIcon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' },
      { title: 'Fraud Alerts', value: values.fraudAlerts ?? 0, label: 'Fraud Alerts', iconBg: 'bg-[#fff7ed]', iconColor: 'text-[#ea580c]', svgIcon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z' }
    ];
  }, [dashboard]);

  const activeElections = (dashboard?.elections || []).filter((election) => election.status === 'active').slice(0, 4);
  return (
    <>
      <div className="text-left">
        <h2 className="text-2xl font-bold text-[#0f172a] tracking-tight">Dashboard</h2>
        <p className="text-[14px] font-medium text-[#64748b] mt-0.5">Overview of all election activities and system health.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {stats.map((stat, i) => <StatCard key={i} {...stat} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#e2e8f0] rounded-2xl p-6 text-left flex flex-col shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-[14px] font-bold text-[#0f172a]">Active Elections</h3>
            <button onClick={() => navigate('/admin/elections')} className="text-[13px] font-bold text-[#16a34a] hover:underline">Manage Elections</button>
          </div>
          <div className="space-y-3">
            {activeElections.length ? activeElections.map((election) => (
              <div key={election.id} className="p-4 border border-[#e2e8f0] rounded-xl flex items-center justify-between hover:bg-[#f8fafc]/80 transition-colors">
                <div>
                  <h4 className="text-[14px] font-bold text-[#0f172a]">{election.title}</h4>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-bold bg-[#ecfdf5] text-[#15803d] px-2 py-0.5 rounded-full uppercase tracking-wider">{election.status}</span>
                    <span className="text-[12px] text-[#94a3b8] font-medium">{election.votes.toLocaleString()} votes</span>
                  </div>
                </div>
              </div>
            )) : <p className="text-[13px] font-medium text-[#64748b]">No active elections yet.</p>}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#e2e8f0] rounded-2xl p-6 text-left flex flex-col justify-between shadow-sm">
          <div>
            <h3 className="text-[14px] font-bold text-[#0f172a] mb-2">Audit Center</h3>
            <p className="text-[13px] text-[#64748b] font-medium leading-relaxed">
              Login history and administrative activity are separated from the dashboard and paginated for faster review.
            </p>
          </div>
          <button
            onClick={() => navigate('/admin/audit-logs')}
            className="mt-5 py-3 bg-[#f8fafc] text-[#475569] rounded-xl font-bold text-[14px] hover:bg-[#f1f5f9] transition-all border border-[#e2e8f0] shadow-sm"
          >
            Open Audit Logs
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#e2e8f0] rounded-2xl p-6 text-left shadow-sm">
        <h3 className="text-[14px] font-bold text-[#0f172a] mb-4">Quick Actions</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button onClick={() => navigate('/admin/elections')} className="py-3 bg-[#f0fdf4] text-[#15803d] rounded-xl font-bold text-[14px] hover:bg-[#dcfce7] transition-all border border-[#bbf7d0]/30 shadow-sm">New Election</button>
          <button onClick={() => navigate('/admin/candidates')} className="py-3 bg-[#eff6ff] text-[#1d4ed8] rounded-xl font-bold text-[14px] hover:bg-[#dbeafe] transition-all border border-[#bfdbfe]/30 shadow-sm">Add Candidate</button>
          <button onClick={() => navigate('/admin/voters')} className="py-3 bg-[#eff6ff] text-[#1d4ed8] rounded-xl font-bold text-[14px] hover:bg-[#dbeafe] transition-all border border-[#bfdbfe]/30 shadow-sm">Import Voters</button>
          <button onClick={() => navigate('/admin/results')} className="py-3 bg-[#f0fdf4] text-[#15803d] rounded-xl font-bold text-[14px] hover:bg-[#dcfce7] transition-all border border-[#bbf7d0]/30 shadow-sm">View Results</button>
        </div>
      </div>
    </>
  );
};

export default AdminDashboard;
