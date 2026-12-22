import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import VoterCardsPanel from "../components/VoterCardsPanel";
import { api } from "../lib/api";

const VoterCardsRoute = () => {
  const navigate = useNavigate();
  const [voters, setVoters] = useState([]);
  const [elections, setElections] = useState([]);

  useEffect(() => {
    Promise.all([api.get("/voters"), api.get("/elections")])
      .then(([voterList, electionList]) => {
        setVoters(voterList);
        setElections(electionList);
      })
      .catch((error) => toast.error(error.message));
  }, []);

  return (
    <VoterCardsPanel
      votersDataset={voters}
      elections={elections}
      onBackToVoters={() => navigate("/admin/voters")}
    />
  );
};

export default VoterCardsRoute;
