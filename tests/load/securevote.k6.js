/**
 * SecureVote Staging Load Test (k6)
 *
 * SAFETY: Run ONLY against an isolated staging environment with synthetic voters
 * and a dedicated test election. NEVER point BASE_URL at a production election.
 *
 * Usage:
 *   BASE_URL=https://staging.example.com \
 *   SYNTHETIC_CODES="SYNTH-00001,SYNTH-00002" \
 *   k6 run tests/load/securevote.k6.js
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Rate, Counter } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:3000";
const CODES = (__ENV.SYNTHETIC_CODES || "").split(",").map((s) => s.trim()).filter(Boolean);
const SCENARIO = __ENV.SCENARIO || "ramp"; // portal | auth | ballot | submit | spike | endurance

const authDuration = new Trend("sv_auth_duration");
const ballotLoadDuration = new Trend("sv_ballot_load_duration");
const submitDuration = new Trend("sv_ballot_submit_duration");
const ballotsAccepted = new Counter("sv_ballots_accepted");
const submitErrorRate = new Rate("sv_submit_error_rate");

const scenarioMap = {
  portal: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "30s", target: 100 },
      { duration: "30s", target: 250 },
      { duration: "30s", target: 500 },
      { duration: "30s", target: 1000 },
      { duration: "30s", target: 2000 },
      { duration: "30s", target: 0 },
    ],
  },
  spike: {
    executor: "ramping-vus",
    startVUs: 100,
    stages: [
      { duration: "20s", target: 100 },
      { duration: "5s", target: 500 },
      { duration: "20s", target: 500 },
      { duration: "5s", target: 1000 },
      { duration: "20s", target: 1000 },
      { duration: "5s", target: 2000 },
      { duration: "30s", target: 2000 },
      { duration: "10s", target: 100 },
      { duration: "20s", target: 100 },
    ],
  },
  endurance: {
    executor: "constant-vus",
    vus: Number(__ENV.ENDURANCE_VUS || 200),
    duration: `${Number(__ENV.ENDURANCE_MINUTES || 15)}m`,
  },
  ramp: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "15s", target: 10 },
      { duration: "15s", target: 25 },
      { duration: "15s", target: 50 },
      { duration: "20s", target: 100 },
      { duration: "20s", target: 200 },
      { duration: "20s", target: 500 },
      { duration: "15s", target: 0 },
    ],
  },
};

export const options = {
  scenarios: {
    active_test: scenarioMap[SCENARIO] || scenarioMap.ramp,
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1500", "p(99)<3000"],
    sv_submit_error_rate: ["rate<0.005"],
  },
};

export default function () {
  const headers = {
    "Content-Type": "application/json",
    "X-Requested-With": "SecureVote",
  };

  // 1. Portal access
  const portalRes = http.get(`${BASE_URL}/login/voter`);
  check(portalRes, { "portal 200": (r) => r.status === 200 });

  if (SCENARIO === "portal") {
    sleep(0.5);
    return;
  }

  // 2. Voter authentication (requires synthetic staging secret codes)
  if (!CODES.length) {
    sleep(0.5);
    return;
  }
  const code = CODES[(__VU + __ITER * 17) % CODES.length];
  const authRes = http.post(`${BASE_URL}/api/auth/voter`, JSON.stringify({ secretCode: code }), { headers });
  authDuration.add(authRes.timings.duration);
  if (authRes.status !== 200) {
    sleep(0.5);
    return;
  }
  const voter = authRes.json("user");

  // 3. Ballot load
  const ballotRes = http.get(`${BASE_URL}/api/positions/active?voterId=${encodeURIComponent(voter.id)}`, { headers });
  ballotLoadDuration.add(ballotRes.timings.duration);
  const okBallot = check(ballotRes, { "ballot 200": (r) => r.status === 200 });
  if (!okBallot) {
    sleep(0.5);
    return;
  }

  if (SCENARIO === "submit" || SCENARIO === "ramp") {
    const positions = ballotRes.json() || [];
    const votes = positions
      .filter((p) => Array.isArray(p.candidates) && p.candidates.length > 0)
      .map((p) => ({
        positionId: p.positionId,
        candidateId: p.candidates[__VU % p.candidates.length].id,
      }));
    if (votes.length === positions.length && votes.length > 0) {
      const submitRes = http.post(
        `${BASE_URL}/api/ballots/submit`,
        JSON.stringify({
          voterId: voter.id,
          submissionId: `k6-${__VU}-${__ITER}-${Date.now()}`,
          revokeAfterSubmit: true,
          votes,
        }),
        { headers }
      );
      submitDuration.add(submitRes.timings.duration);
      const validOutcome = submitRes.status === 201 || submitRes.status === 409;
      submitErrorRate.add(!validOutcome);
      if (submitRes.status === 201) ballotsAccepted.add(1);
    }
  }

  sleep(1);
}
