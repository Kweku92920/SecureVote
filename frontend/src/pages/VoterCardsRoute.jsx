import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import VoterCardsPanel from "../components/VoterCardsPanel";
import { api } from "../lib/api";

const VoterCardsRoute = () => {
  const navigate = useNavigate();
  const [voters, setVoters] = useState([]);
  const [elections, setElections] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(24);
  const [onlyVerified, setOnlyVerified] = useState(true);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    pageSize: 24,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get("/elections")
      .then((list) => setElections(Array.isArray(list) ? list : []))
      .catch((error) => toast.error(error.message));
  }, []);

  const loadCards = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.set("paginated", "1");
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      params.set("filter", onlyVerified ? "verified" : "all");
      params.set("sortBy", "name");
      params.set("sortDir", "asc");
      const res = await api.get(`/voters?${params.toString()}`);
      if (res && Array.isArray(res.items)) {
        setVoters(res.items);
        setPagination({
          total: Number(res.total || 0),
          page: Number(res.page || 1),
          pageSize: Number(res.pageSize || pageSize),
          totalPages: Math.max(Number(res.totalPages || 1), 1),
        });
      } else if (Array.isArray(res)) {
        setVoters(res);
        setPagination({
          total: res.length,
          page: 1,
          pageSize: res.length || pageSize,
          totalPages: 1,
        });
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, onlyVerified]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  return (
    <VoterCardsPanel
      votersDataset={voters}
      elections={elections}
      onlyVerified={onlyVerified}
      onOnlyVerifiedChange={(val) => {
        setOnlyVerified(val);
        setPage(1);
      }}
      pagination={pagination}
      pageSize={pageSize}
      onPageChange={setPage}
      onPageSizeChange={(nextSize) => {
        setPageSize(nextSize);
        setPage(1);
      }}
      loading={loading}
      onBackToVoters={() => navigate("/admin/voters")}
    />
  );
};

export default VoterCardsRoute;
