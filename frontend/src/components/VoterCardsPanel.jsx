import React, { useState, useMemo } from "react";
import { ArrowLeft, Printer, IdCard } from "lucide-react";
import VoterCardBadge from "./VoterCardBadge";
import { Button, Card, EmptyState, PageHeader, Select } from "./ui";

const VoterCardsPanel = ({ votersDataset = [], elections = [], onBackToVoters }) => {
  const [selectedElection, setSelectedElection] = useState("all");
  const [onlyVerified, setOnlyVerified] = useState(true);

  const printableCards = useMemo(() => {
    return votersDataset.filter((voter) => {
      if (onlyVerified && voter.status !== "Verified") return false;
      return true;
    });
  }, [votersDataset, onlyVerified]);

  return (
    <div className="space-y-6 text-left">
      <div className="no-print">
        <PageHeader
          title="Voter cards"
          description="Generate printable credential cards with voter names and one-time secret codes."
          actions={
            <>
              <Button variant="secondary" onClick={onBackToVoters}>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to voters
              </Button>
              <Button
                onClick={() => window.print()}
                disabled={printableCards.length === 0}
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Print {printableCards.length} {printableCards.length === 1 ? "card" : "cards"}
              </Button>
            </>
          }
        />
      </div>

      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="sm:w-64">
            <Select
              aria-label="Filter by election"
              value={selectedElection}
              onChange={(e) => setSelectedElection(e.target.value)}
            >
              <option value="all">All elections</option>
              {elections.map((election) => (
                <option key={election.id} value={election.id}>
                  {election.title}
                </option>
              ))}
            </Select>
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyVerified}
              onChange={(e) => setOnlyVerified(e.target.checked)}
              className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
            />
            <span className="text-[13.5px] font-medium text-[var(--sv-text-secondary)]">
              Verified voters only
            </span>
          </label>
        </div>

        <p className="text-[13px] text-[var(--sv-text-muted)] tabular-nums">
          <strong className="font-semibold text-[var(--sv-text)]">{printableCards.length}</strong> ready to print
        </p>
      </Card>

      {printableCards.length > 0 ? (
        <div className="voter-card-print-area grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 print:grid-cols-2 print:gap-4">
          {printableCards.map((voter, index) => (
            <VoterCardBadge
              key={voter.id || voter.secretCode}
              name={voter.name}
              secretCode={voter.secretCode}
              phone={voter.phone}
              index={index}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={IdCard}
          title="No voter cards match"
          description="Verify registered voters or uncheck the verified-only filter to preview credential cards."
        />
      )}

      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          @page { size: A4; margin: 12mm; }
          .voter-card-print-area {
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 12px !important;
          }
        }
      `,
        }}
      />
    </div>
  );
};

export default VoterCardsPanel;
