import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { api } from '../lib/api';

const formatWhen = () =>
  new Date().toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

const PodiumSlot = ({ candidate, place, heightClass }) => {
  if (!candidate) {
    return (
      <div className={`flex flex-col items-center justify-end ${heightClass} opacity-40`}>
        <div className="w-full max-w-[120px] rounded-t-2xl bg-neutral-200 border border-neutral-300 h-16 flex items-center justify-center text-[12px] font-bold text-neutral-500">
          —
        </div>
        <p className="mt-2 text-[11px] font-bold text-neutral-400 uppercase">#{place}</p>
      </div>
    );
  }

  return (
    <div className={`flex flex-col items-center justify-end ${heightClass}`}>
      <div className="text-center mb-2 px-2">
        <p className="text-[13px] font-extrabold text-[#0f172a] leading-tight line-clamp-2">{candidate.name}</p>
        <p className="text-[11px] font-semibold text-[#64748b]">{candidate.party}</p>
        <p className="text-[12px] font-black text-[#16a34a] tabular-nums mt-0.5">
          {(candidate.votes ?? 0).toLocaleString()} ({candidate.sharePct ?? 0}%)
        </p>
      </div>
      <div
        className={`w-full max-w-[120px] rounded-t-2xl border-2 flex items-end justify-center pb-3 ${
          place === 1
            ? 'bg-gradient-to-t from-[#fbbf24] to-[#fde68a] border-[#f59e0b] h-32'
            : place === 2
              ? 'bg-gradient-to-t from-[#cbd5e1] to-[#f1f5f9] border-[#94a3b8] h-24'
              : 'bg-gradient-to-t from-[#fdba74] to-[#ffedd5] border-[#fb923c] h-20'
        }`}
      >
        <span className="text-2xl font-black text-[#0f172a]/80">#{place}</span>
      </div>
    </div>
  );
};

export default function Results() {
  const [podiumResults, setPodiumResults] = useState([]);
  const [selectedElectionTitle, setSelectedElectionTitle] = useState('');
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const [printedAt] = useState(() => formatWhen());

  useEffect(() => {
    api
      .get('/results/podium')
      .then((results) => {
        setPodiumResults(results);
      })
      .catch((error) => toast.error(error.message));
  }, []);

  const electionGroups = useMemo(() => {
    const groups = new Map();
    for (const row of podiumResults) {
      const electionTitle = row.electionTitle || row.title || 'Unknown';
      if (!groups.has(electionTitle)) {
        groups.set(electionTitle, []);
      }
      groups.get(electionTitle).push(row);
    }
    return Array.from(groups.entries());
  }, [podiumResults]);

  const filteredResults = useMemo(() => {
    if (!selectedElectionTitle) return podiumResults;
    return podiumResults.filter((row) => (row.electionTitle || row.title || 'Unknown') === selectedElectionTitle);
  }, [podiumResults, selectedElectionTitle]);

  const positionOptions = useMemo(() => filteredResults, [filteredResults]);

  const position = useMemo(() => {
    if (!selectedPositionId) return null;
    return filteredResults.find((row) => row.positionId === selectedPositionId) || null;
  }, [filteredResults, selectedPositionId]);

  const [first, second, third] = position?.podium ?? [];
  const rankings = position?.rankings ?? [];

  const exportCsv = () => {
    const rowsToExport = position ? [position] : filteredResults;
    if (!rowsToExport.length) return;

    const lines = [['Election', 'Position', 'Winner', 'Votes Cast', 'Turnout %'].join(',')];
    for (const row of rowsToExport) {
      const winnerName = row.winner?.name || (row.tiedLeaders?.length ? 'Tie' : 'Pending');
      lines.push(
        [
          `"${String(row.electionTitle || '').replace(/"/g, '""')}"`,
          `"${String(row.title || '').replace(/"/g, '""')}"`,
          `"${String(winnerName).replace(/"/g, '""')}"`,
          row.votesCast || 0,
          row.turnoutPct ?? 0,
        ].join(',')
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedElectionTitle || 'results').replace(/\s+/g, '_')}_summary.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printResults = () => window.print();

  const handleElectionChange = (event) => {
    const nextElectionTitle = event.target.value;
    setSelectedElectionTitle(nextElectionTitle);
    setSelectedPositionId('');
  };

  const handlePositionChange = (event) => {
    setSelectedPositionId(event.target.value);
  };

  const pageHeading = selectedPositionId && position
    ? (position.electionTitle || position.title || 'Results')
    : selectedElectionTitle
      ? `${selectedElectionTitle} results`
      : 'Election results';

  const pageSubheading = selectedPositionId && position
    ? `Position: ${position.title}`
    : selectedElectionTitle
      ? 'Review all positions in this election'
      : 'Filter by election or by a specific position';

  return (
    <div id="results-print-root" className="space-y-6 lg:space-y-8 text-left animate-in fade-in duration-200">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          body * { visibility: hidden !important; }
          #results-print-root, #results-print-root * { visibility: visible !important; }
          #results-print-root {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            padding: 0 12mm 12mm !important;
          }
          .print\\:shadow-none { box-shadow: none !important; }
        }
      `,
        }}
      />

      <header className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-6 border-b border-[#e2e8f0]/60 pb-6">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#64748b] print:text-black">
            Winners' podium
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0f172a] tracking-tight">
            {pageHeading}
          </h1>
          <div className="text-[13px] font-semibold text-[#475569]">
            {pageSubheading}
          </div>
          <p className="text-[13px] sm:text-[14px] text-[#475569] max-w-xl leading-relaxed">
            Aggregated by election and position. Printed {printedAt}.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-2 shrink-0 w-full xl:w-auto">
          <select
            value={selectedElectionTitle}
            onChange={handleElectionChange}
            className="w-full sm:min-w-[220px] px-4 py-2.5 bg-white border border-[#e2e8f0] rounded-xl text-[14px] text-[#334155] font-semibold focus:outline-none focus:border-[#16a34a] shadow-sm print:border print:shadow-none print:hidden"
          >
            <option value="">All elections</option>
            {electionGroups.map(([electionTitle]) => (
              <option key={electionTitle} value={electionTitle}>
                {electionTitle}
              </option>
            ))}
          </select>
          <select
            value={selectedPositionId}
            onChange={handlePositionChange}
            className="w-full sm:min-w-[220px] px-4 py-2.5 bg-white border border-[#e2e8f0] rounded-xl text-[14px] text-[#334155] font-semibold focus:outline-none focus:border-[#16a34a] shadow-sm print:border print:shadow-none print:hidden"
          >
            <option value="">All positions</option>
            {positionOptions.map((row) => (
              <option key={row.positionId} value={row.positionId}>
                {row.title}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-[#e2e8f0] bg-white font-bold text-[13px] text-[#334155] hover:bg-[#f8fafc] shadow-sm transition-colors print:hidden"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={printResults}
              className="flex-1 sm:flex-none inline-flex justify-center items-center gap-2 px-4 py-2.5 bg-[#0f172a] hover:bg-[#1e293b] text-white font-bold rounded-xl text-[13px] shadow-md transition-colors print:hidden"
            >
              Print
            </button>
          </div>
        </div>
      </header>

      {!selectedPositionId && selectedElectionTitle ? (
        <section className="rounded-[1.75rem] border border-[#e2e8f0] bg-white p-5 sm:p-7 shadow-md">
          <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-[17px] font-extrabold text-[#0f172a]">Positions in this election</h3>
              <p className="text-[13px] text-[#64748b] font-medium mt-1">
                Review the results for every position in {selectedElectionTitle}.
              </p>
            </div>
            <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-[#64748b]">
              {filteredResults.length} position{filteredResults.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredResults.map((row) => {
              const winnerName = row.winner?.name || (row.tiedLeaders?.length ? 'Tie' : 'Pending');
              return (
                <button
                  key={row.positionId}
                  type="button"
                  onClick={() => setSelectedPositionId(row.positionId)}
                  className="rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] p-4 text-left shadow-sm transition hover:border-[#16a34a] hover:bg-white"
                >
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#64748b]">{row.title}</p>
                  <p className="mt-3 text-[15px] font-extrabold text-[#0f172a]">{winnerName}</p>
                  <div className="mt-3 flex items-center justify-between text-[12px] font-semibold text-[#475569]">
                    <span>{row.votesCast?.toLocaleString() ?? 0} votes</span>
                    <span>{row.turnoutPct ?? 0}% turnout</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : position && (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
            <article className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">Registered electorate</p>
              <p className="mt-2 text-3xl font-black text-[#0f172a] tabular-nums">
                {(position.totalVoters ?? 0).toLocaleString()}
              </p>
            </article>
            <article className="rounded-2xl border border-[#bbf7d0] bg-gradient-to-br from-[#ecfdf5] to-white p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#15803d]">Votes cast</p>
              <p className="mt-2 text-3xl font-black text-[#166534] tabular-nums">
                {(position.votesCast ?? 0).toLocaleString()}
                <span className="text-base font-bold text-[#15803d] ml-2">{position.turnoutPct}%</span>
              </p>
            </article>
            <article className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">Winner</p>
              <p className="mt-2 text-lg font-extrabold text-[#0f172a]">
                {position.tiedLeaders?.length
                  ? `Tie (${position.tiedLeaders.length})`
                  : position.winner?.name || 'Pending'}
              </p>
            </article>
            <article className="rounded-2xl border border-[#e2e8f0] bg-[#fafafa] p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">Status</p>
              <p className="mt-2 text-lg font-extrabold text-[#475569] uppercase">{position.status}</p>
            </article>
          </section>

          {position.votesCast > 0 ? (
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-1 rounded-[1.75rem] border border-[#e2e8f0] bg-gradient-to-b from-[#f8fafc] to-white p-6 lg:p-7 shadow-md">
                <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#64748b] mb-6 text-center">
                  Podium — top 3
                </p>
                <div className="grid grid-cols-3 gap-3 items-end min-h-[220px]">
                  <PodiumSlot candidate={second} place={2} heightClass="order-1" />
                  <PodiumSlot candidate={first} place={1} heightClass="order-2" />
                  <PodiumSlot candidate={third} place={3} heightClass="order-3" />
                </div>
                {position.tiedLeaders?.length > 0 && (
                  <p className="mt-4 text-center text-[12px] font-semibold text-[#b45309]">
                    Tie at the top between {position.tiedLeaders.map((c) => c.name).join(', ')}
                  </p>
                )}
              </div>

              <div className="lg:col-span-2 rounded-[1.75rem] border border-[#e2e8f0] bg-white p-5 sm:p-7 shadow-md overflow-hidden">
                <div className="mb-8">
                  <h3 className="text-[17px] font-extrabold text-[#0f172a]">Full ranked results</h3>
                  <p className="text-[13px] text-[#64748b] font-medium mt-1">
                    Winners and runners-up per contested position
                  </p>
                </div>

                <ul className="space-y-8">
                  {rankings.map((c) => {
                    const isPodium = c.rank <= 3 && c.votes > 0;
                    return (
                      <li key={c.id} className="relative">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-3">
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <span
                              className={`tabular-nums w-8 h-8 shrink-0 flex items-center justify-center rounded-xl text-[13px] font-black ${
                                isPodium ? 'bg-[#dcfce7] text-[#166534]' : 'bg-neutral-100 text-[#475569]'
                              }`}
                            >
                              #{c.rank}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-[#0f172a] text-[14px] sm:text-[15px] truncate">
                                {c.name}
                                {c.rank === 1 && !position.tiedLeaders?.length ? (
                                  <span className="ml-2 text-[10px] font-black uppercase text-[#16a34a]">Winner</span>
                                ) : null}
                                {c.rank === 2 ? (
                                  <span className="ml-2 text-[10px] font-black uppercase text-[#64748b]">Runner-up</span>
                                ) : null}
                              </p>
                              <p className="text-[12px] font-semibold text-[#64748b]">{c.party}</p>
                            </div>
                          </div>
                          <p className="text-[15px] sm:text-[16px] font-black text-[#0f172a] tabular-nums">
                            {(c.votes ?? 0).toLocaleString()}
                            <span className="font-bold text-[#64748b] text-[13px] ml-1.5">{c.sharePct}%</span>
                          </p>
                        </div>
                        <div className="h-3 rounded-full bg-neutral-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#16a34a] transition-[width] duration-500 ease-out"
                            style={{ width: `${Math.min(c.sharePct ?? 0, 100)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          ) : (
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-10 text-center text-[#64748b] font-medium">
              Ballots will appear when candidates receive votes.
            </div>
          )}
        </>
      )}
    </div>
  );
}
