import React, { useState, useMemo } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Printer, IdCard } from "lucide-react";
import VoterCardBadge from "./VoterCardBadge";
import { Button, Card, EmptyState, PageHeader, Select, Skeleton } from "./ui";

const CARD_PAGE_SIZES = [24, 48, 96];

const VoterCardsPanel = ({
  votersDataset = [],
  elections = [],
  onlyVerified: controlledOnlyVerified,
  onOnlyVerifiedChange,
  pagination = null,
  pageSize = 24,
  onPageChange,
  onPageSizeChange,
  loading = false,
  onBackToVoters,
}) => {
  const [selectedElection, setSelectedElection] = useState("all");
  const [localOnlyVerified, setLocalOnlyVerified] = useState(true);

  const isServerPaginated = Boolean(pagination && typeof pagination.total === "number");
  const onlyVerified =
    typeof controlledOnlyVerified === "boolean" ? controlledOnlyVerified : localOnlyVerified;

  const handleOnlyVerifiedChange = (checked) => {
    if (typeof onOnlyVerifiedChange === "function") {
      onOnlyVerifiedChange(checked);
    } else {
      setLocalOnlyVerified(checked);
    }
  };

  const printableCards = useMemo(() => {
    if (isServerPaginated) return votersDataset;
    return votersDataset.filter((voter) => {
      if (onlyVerified && voter.status !== "Verified") return false;
      return true;
    });
  }, [isServerPaginated, votersDataset, onlyVerified]);

  const totalMatching = isServerPaginated ? pagination.total : printableCards.length;
  const currentPage = isServerPaginated ? Math.max(pagination.page || 1, 1) : 1;
  const totalPages = isServerPaginated ? Math.max(pagination.totalPages || 1, 1) : 1;
  const rangeStart = totalMatching === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = totalMatching === 0 ? 0 : Math.min(rangeStart + printableCards.length - 1, totalMatching);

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

      <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-full sm:w-60">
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
              onChange={(e) => handleOnlyVerifiedChange(e.target.checked)}
              className="w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
            />
            <span className="text-[13.5px] font-medium text-[var(--sv-text-secondary)]">
              Verified voters only
            </span>
          </label>

          {isServerPaginated && typeof onPageSizeChange === "function" && (
            <label className="flex items-center gap-2 text-[13px] text-[var(--sv-text-muted)]">
              <span>Batch size:</span>
              <Select
                aria-label="Cards per batch"
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                className="w-auto h-9 text-[13px]"
              >
                {CARD_PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size} cards
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>

        <p className="text-[13px] text-[var(--sv-text-muted)] tabular-nums">
          {isServerPaginated ? (
            <>
              Batch <strong className="font-semibold text-[var(--sv-text)]">{rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()}</strong> of{" "}
              <strong className="font-semibold text-[var(--sv-text)]">{totalMatching.toLocaleString()}</strong>
            </>
          ) : (
            <>
              <strong className="font-semibold text-[var(--sv-text)]">{printableCards.length}</strong> ready to print
            </>
          )}
        </p>
      </Card>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 no-print">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : printableCards.length > 0 ? (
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

      {isServerPaginated && totalPages > 1 && (
        <Card className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <p className="text-[13px] text-[var(--sv-text-muted)] tabular-nums">
            Showing batch <strong className="text-[var(--sv-text)]">{currentPage}</strong> of{" "}
            <strong className="text-[var(--sv-text)]">{totalPages}</strong> ({totalMatching.toLocaleString()} total cards)
          </p>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              variant="secondary"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => onPageChange?.(Math.max(currentPage - 1, 1))}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              Prev batch
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange?.(Math.min(currentPage + 1, totalPages))}
            >
              Next batch
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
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
