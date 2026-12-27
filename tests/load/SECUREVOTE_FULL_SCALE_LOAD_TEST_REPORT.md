# SecureVote Full-Scale Load, Stress, Integrity, and Recovery Test Report

**Test Date:** December 27, 2026 (`2026-12-27T08:17:23.910Z`)  
**Target Environment:** Isolated Staging Database (`securevote_fullscale_staging`) on MongoDB Atlas (`8.0.40-patch-1d3ae863dea`, Replica Set)  
**Test Population Source:** Exact production registered-voter count (**16,080 voters**)  
**Raw Metrics Archive:** `tests/load/fullscale-results.json`  
**Harness Script:** `tests/load/run-fullscale-suite.mjs`  

> **Safety & Secret Handling Notice:** No production records, votes, elections, administrators, or settings were modified. All SMS provider environment variables were stripped before execution, and **0 real SMS messages** were sent. No database URLs, credentials, cluster hostnames, or real voter PII appear in this report.

---

## A. Executive Summary

A full-population, end-to-end production-realistic load, stress, spike, recovery, pool-saturation, and security test was executed against SecureVote using the exact registered-voter count discovered in MongoDB (**16,080 verified eligible voters**). Every synthetic voter executed the complete multi-step voting workflow against the real Express API and real MongoDB Atlas replica-set transactions:

`GET /login/voter` → `GET /api/voter-access/status` → `POST /api/auth/voter` → `GET /api/positions/active` → `POST /api/ballots/submit` (3-position ballot, `revokeAfterSubmit: true`)

| Headline Metric | Value | Classification |
| :--- | :--- | :--- |
| Registered voters discovered in production | **16,080** (`16,080` Verified, `0` Pending, `0` hasVoted) | Measured |
| Synthetic voters simulated & completed in staging | **16,080 / 16,080 (100.00%)** | Measured |
| Complete 3-position vote rows expected / recorded | **48,240 / 48,240 (100.00%)** | Measured |
| Lost, duplicate, extra, or partial ballots | **0 / 0 / 0 / 0** | Measured |
| `GET /api/results` vs. database tally mismatches | **0** (`48,240` matched) | Measured |
| Highest zero-error simultaneous full-workflow burst | **200 concurrent voters** (`100%` success, `0` errors) | Measured |
| Peak sustained error-free wave throughput (`c=150`) | **672.40 ballots/min** (`56.03` RPS, `wave_9_c150`) | Measured |
| Average sustained wave throughput (15 waves, `13,171` voters) | **657.22 ballots/min** (`54.77` RPS, `0` errors in `20.04` min) | Measured |
| Breaking point under unthrottled single burst | **≥ 500 simultaneous voters** (client timeouts & pool queue saturation) | Measured |
| Recovery / idempotency tests passed | **6 / 6 passed** | Measured |
| Security & access-control checks passed | **5 / 5 suites passed** | Measured |
| Real SMS messages sent | **0** | Measured |
| Production database unchanged & staging cleaned | **Verified** (`13` staging collections dropped, `0` remaining docs) | Measured |

**Bottom Line:** SecureVote **safely and accurately handles all 16,080 registered voters** with zero data loss and zero duplicate votes when traffic is paced at **≤ 150 concurrent voters (~600–670 ballots/min)**, completing the entire electorate in roughly **24–27 minutes** (*estimate based on measured 657.22 bpm average*). Under the current cross-region MongoDB Atlas setup (`87.65 ms` ping RTT, `maxPoolSize: 50`), it **cannot** absorb an unthrottled single burst of **500+ simultaneous ballot submissions** without client timeouts and HTTP 500 pool-checkout failures—though transaction atomicity and idempotency keep election integrity intact.

---

## B. Performance Results

### B.1 Environment, Isolation & Database Baseline *(Measured)*

| Component | Configuration / Baseline |
| :--- | :--- |
| Host runtime | Node.js `v22.24.0`, `4` vCPUs, `4,096 MB` RAM (`3,520 MB` free at setup) |
| MongoDB Atlas | Version `8.0.40-patch-1d3ae863dea`, Replica Set: `true`, Ping RTT: **`87.65 ms`** |
| Pool configuration (`backend/src/prisma.js`) | `maxPoolSize: 50`, `minPoolSize: 5`, `waitQueueTimeoutMS: 10,000 ms` |
| Staging database | `securevote_fullscale_staging` (isolated via `globalThis.__securevoteMongo`) |
| Production settings mirrored | `auditLogging: false`, `voteConfirmation: true`, `ballotSessionMinutes: 15`, `deviceRestrictionEnabled: false` |
| Synthetic ballot schema | 1 active election, 3 positions (`President`, `Vice President`, `Secretary General`), 3 candidates/position (9 total) |
| Staging seed time (`16,080` voters) | `21,365.6 ms` (`21.37 s`) |
| SMS side effects | Disabled (`ARKESEL_*`, `SMS_WEBHOOK_*` stripped before start) |

---

### B.2 Progressive Concurrency Tests (`c = 10` to `1,000`) *(Measured)*

| Test Run | Concurrency | Voters Attempted | Client-Observed Committed | Client Failed | 5xx | Timeouts | Duration (s) | RPS | Ballots / Min | Req Avg (ms) | Req P95 (ms) | Submit P95 (ms) | TX Commit P95 (ms) | Peak Pool Active | Wait Queue Peak | Pool Checkout Fails | RSS End (MB) | ELD P99 (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `progressive_c10` | 10 | 10 | 10 (100%) | 0 | 0 | 0 | 1.46 | 34.32 | 411.83 | 173.08 | 678.94 | 1,193.98 | 94 | 9/50 | 11 | 0 | 196.71 | 24.04 |
| `progressive_c25` | 25 | 25 | 25 (100%) | 0 | 0 | 0 | 3.28 | 38.09 | 457.08 | 401.42 | 1,651.78 | 2,568.48 | 83 | 17/50 | 37 | 0 | 214.46 | 24.36 |
| `progressive_c50` | 50 | 50 | 50 (100%) | 0 | 0 | 0 | 5.45 | 45.87 | 550.39 | 755.94 | 2,936.65 | 3,684.70 | 94 | 25/50 | 79 | 0 | 228.72 | 31.23 |
| `progressive_c100` | 100 | 100 | 100 (100%) | 0 | 0 | 0 | 9.94 | 50.30 | 603.55 | 1,498.25 | 6,756.87 | 6,769.61 | 853 | 39/50 | 176 | 0 | 231.23 | 35.32 |
| `progressive_c200` | 200 | 200 | 200 (100%) | 0 | 0 | 0 | 19.27 | 51.90 | 622.75 | 3,541.41 | 10,839.40 | 10,874.23 | 922 | 50/50 | 357 | 0 | 274.83 | 40.04 |
| `progressive_c500` | 500 | 500 | 0 (0%)* | 500* | 0 | 500 | 44.07 | 56.73 | 0.00* | 8,295.92 | 35,064.35 | 35,077.06 | 0* | 50/50 | 957 | 0 | 239.47 | 45.06 |
| `progressive_c1000` | 1,000 | 1,000 | 587 (58.7%) | 413 | 413 | 0 | 81.97 | 55.96 | 429.70 | 10,206.63 | 28,070.96 | 30,069.44 | 1,005 | 50/50 | 1,949 | 802 | 278.89 | 43.22 |

\* **Important Measured Reconcile Finding:** In `progressive_c500`, all 500 clients timed out at the 35 s client HTTP limit while waiting on the saturated pool queue (`waitQueuePeak: 957`), **yet MongoDB continued executing those in-flight server requests**. Those 500 transactions spilled into `progressive_c1000` (which logged `905` `commitTransaction` commands despite only `587` client-observed `201` responses) and triggered **`802` pool checkout failures** and **`413` HTTP 500s** on `GET /api/positions/active`. Immediate DB reconciliation after `progressive` confirmed **`1,472` voters committed (`4,416` votes)** = `385` (`c10–c200`) + **`500`** (all `c500` timeouts committed!) + `587` (`c1000`).

Additional MongoDB command telemetry (progressive):
- Zero failed MongoDB commands (`commandsFailed: 0`) and zero transient transaction errors (`transientErrors: 0`) across all progressive runs.
- `poolCheckOutWait` P95 grew steeply with concurrency: `101.58 ms` (`c=10`) → `518.89 ms` (`c=25`) → `914.26 ms` (`c=50`) → `1,845.27 ms` (`c=100`) → `2,993.12 ms` (`c=200`) → `8,926.32 ms` (`c=500`) → `10,005.22 ms` (`c=1,000`, hitting the `10,000 ms` timeout ceiling).
- Event-loop delay remained healthy (`eldP99` `24.04–45.06 ms`), and server CPU stayed under `7.2%` of 4 cores across all runs.

---

### B.3 Extreme Spike & Recovery Tests (`c = 2,000` and `c = 5,000`) *(Measured)*

Each spike ran in a clean process against the isolated staging database, followed immediately by a 10-voter recovery probe.

| Test Run | Concurrency | Client-Observed Committed | Client Failed | HTTP 4xx | HTTP 5xx | Timeouts | Duration (s) | RPS | Req P95 (ms) | TX Commit P95 (ms) | Wait Queue Peak | Pool Checkout Fails | Aborted TX | RSS End (MB) | ELD P99 (ms) | Immediate Recovery Probe (10 Voters) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `spike_c2000` | 2,000 | 51 (2.55%) | 1,949 | 0 | 1,311 | 638 | 73.55 | 109.67 | 35,000.88 | 1,014 | 1,959 | 1,541 | 28 | 230.77 | 39.52 | **10/10** in `3,118.06 ms`, `0` 5xx, P95 `1,167.59 ms` |
| `spike_c5000` | 5,000 | 430 (8.60%) | 4,570 | 497 | 3,689 | 1,361 | 92.25 | 191.64 | 35,027.93 | 1,050 | 2,999 | 4,033 | 44 | 718.53 | 50.14 | **10/10** in `4,908.00 ms`, `0` 5xx, P95 `2,012.49 ms` |

Failure breakdown:
- `spike_c2000`: `auth:500` (`851`), `positions:500` (`233`), `submit:500` (`227`), `submit:CLIENT_TIMEOUT` (`638`).
- `spike_c5000`: `auth:401` (`497`), `auth:500` (`2,949`), `positions:500` (`432`), `submit:500` (`308`), `submit:CLIENT_TIMEOUT` (`384`).
- MongoDB server health: `commandsFailed: 0`, `transientErrors: 0`; `28` (`c=2,000`) and `44` (`c=5,000`) transactions aborted cleanly without leaving partial ballots.
- **Post-spike reconciliation:** Database showed **`2,909` total voted (`8,727` votes, `0` partial ballots)** vs. `1,973` client-observed across progressive + spikes + probes — confirming **`936` additional voters** whose clients timed out or saw errors actually had their complete atomic ballot commit in MongoDB.

---

### B.4 Sustained Full-Population Waves (`13,171` Remaining Voters at `c = 150`) *(Measured)*

To complete the entire **16,080** electorate after progressive and spike tests (`16,080 - 2,909 = 13,171`), 15 consecutive waves ran at `c = 150` concurrent voters.

| Wave | Voters | Committed | Failed | Duration (s) | RPS | Ballots / Min | Req Avg (ms) | Req P95 (ms) | Submit P95 (ms) | TX Commit P95 (ms) | Pool Fails | Wait Queue Peak | RSS End (MB) | ELD P99 (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `wave_1_c150` | 1,000 | 1,000 | 0 | 89.26 | 56.02 | 672.22 | 2,571.33 | 9,902.89 | 11,032.33 | 1,003 | 0 | 232 | 273.97 | 36.37 |
| `wave_2_c150` | 1,000 | 1,000 | 0 | 92.02 | 54.34 | 652.09 | 2,658.34 | 9,027.62 | 9,901.15 | 1,002 | 0 | 234 | 289.33 | 37.68 |
| `wave_3_c150` | 1,000 | 1,000 | 0 | 92.00 | 54.35 | 652.17 | 2,632.98 | 9,128.28 | 12,096.05 | 998 | 0 | 233 | 344.19 | 38.11 |
| `wave_4_c150` | 500 | 500 | 0 | 46.11 | 54.23 | 650.71 | 2,503.15 | 10,010.95 | 12,968.61 | 953 | 0 | 252 | 347.61 | 37.45 |
| `wave_5_c150` | 1,000 | 1,000 | 0 | 90.52 | 55.24 | 662.89 | 2,641.60 | 9,913.28 | 11,018.29 | 1,008 | 0 | 236 | 310.43 | 35.75 |
| `wave_6_c150` | 1,000 | 1,000 | 0 | 90.96 | 54.97 | 659.66 | 2,630.39 | 9,023.94 | 9,885.78 | 950 | 0 | 249 | 318.54 | 38.47 |
| `wave_7_c150` | 1,000 | 1,000 | 0 | 90.98 | 54.96 | 659.48 | 2,601.34 | 9,047.02 | 12,084.70 | 989 | 0 | 232 | 338.27 | 38.11 |
| `wave_8_c150` | 500 | 500 | 0 | 46.97 | 53.23 | 638.75 | 2,532.92 | 9,083.63 | 12,995.37 | 985 | 0 | 257 | 347.94 | 38.86 |
| `wave_9_c150` | 1,000 | 1,000 | 0 | 89.24 | 56.03 | **672.40** | 2,583.89 | 9,921.90 | 10,926.61 | 1,005 | 0 | 232 | 321.64 | 38.27 |
| `wave_10_c150` | 1,000 | 1,000 | 0 | 91.12 | 54.87 | 658.46 | 2,642.31 | 9,025.24 | 9,906.35 | 988 | 0 | 243 | 337.52 | 37.13 |
| `wave_11_c150` | 1,000 | 1,000 | 0 | 94.00 | 53.19 | 638.31 | 2,714.90 | 9,066.36 | 12,179.55 | 1,004 | 0 | 255 | 338.02 | 38.21 |
| `wave_12_c150` | 500 | 500 | 0 | 46.92 | 53.28 | 639.35 | 2,540.47 | 9,085.75 | 13,001.53 | 951 | 0 | 240 | 338.77 | 36.70 |
| `wave_13_c150` | 1,000 | 1,000 | 0 | 89.33 | 55.98 | 671.73 | 2,606.63 | 9,920.31 | 11,057.43 | 1,000 | 0 | 238 | 325.70 | 35.42 |
| `wave_14_c150` | 1,000 | 1,000 | 0 | 89.94 | 55.59 | 667.12 | 2,597.82 | 9,008.91 | 9,892.45 | 996 | 0 | 241 | 341.62 | 38.21 |
| `wave_15_c150` | 671 | 671 | 0 | 63.06 | 53.20 | 638.41 | 2,646.69 | 9,103.67 | 12,910.49 | 997 | 0 | 234 | 351.58 | 37.49 |

**Wave Aggregate Summary:**
- **Total voters processed:** `13,171 / 13,171` (**100.00% success**, **0** HTTP 4xx, **0** HTTP 5xx, **0** timeouts, **0** pool checkout failures, **0** failed MongoDB commands across `107,081` MongoDB commands and `65,855` HTTP requests).
- **Total elapsed wave time:** `1,202.43 s` (**20.04 minutes**).
- **Weighted average throughput:** **`657.22` ballots/min** (`54.77` RPS); range `638.31–672.40` ballots/min.
- **Latency stability:** Submit P95 stayed tightly bounded (`9,885.78–13,001.53 ms`); TX Commit P95 stayed `950–1,008 ms`.
- **Resource stability:** Memory plateaued smoothly (`273.97–351.58 MB` RSS, no runaway leak); `eldP99` remained `35.42–38.86 ms`.

---

### B.5 Connection-Pool Saturation Test (`maxPoolSize: 5`) *(Measured)*

Simulated constrained database connections (`maxPoolSize: 5`, `minPoolSize: 1`, `waitQueueTimeoutMS: 2,000 ms`) with a `30`-voter simultaneous ballot burst:
- **Result:** `30 / 30` committed (`201`), `0` HTTP 500s, `0` other errors in `4,676.64 ms`.
- **Pool metrics:** `poolPeakActive: 5`, `poolWaitQueuePeak: 55`, `poolCheckOutFailures: 0`.
- **Immediate recovery probe:** `5 / 5` committed in `998.69 ms`.

---

### B.6 Recovery, Idempotency & Atomicity Verification *(Measured)*

All **6 / 6** targeted fault-recovery tests passed:

| Scenario | Observed Evidence | Status |
| :--- | :--- | :--- |
| Double-click submit (same `submissionId`, 5× concurrent) | HTTP `[201, 200, 200, 200, 200]`; `voteRowsInDb: 3` (1 complete ballot) | **PASS** |
| Conflicting `submissionId`s (5× concurrent) | HTTP `[201, 409, 409, 409, 409]`; `1` committed, `4` rejected; `voteRowsInDb: 3` | **PASS** |
| Retry after simulated timeout | Pre-submit `confirm`: `"not_recorded"` → 1st submit `201` → retry `200` (`alreadyRecorded: true`) → post-submit `confirm`: `"recorded"`; `voteRowsInDb: 3` | **PASS** |
| Network abort mid-submit & recover | Client received `SIMULATED_ABORT` → `POST /api/ballots/confirm` returned `"recorded"`; `voteRowsInDb: 3` | **PASS** |
| Partial ballot payload rejected | HTTP `400`; `voteRowsInDb: 0` | **PASS** |
| Background queues & SMS disabled | End queue snapshot `{ active: 0, pending: 0 }`; `realSmsSentCount: 0` | **PASS** |

---

### B.7 Security & Access-Control Verification *(Measured)*

All **5 / 5** security test suites passed:

| Check | Result | Status |
| :--- | :--- | :--- |
| Device restriction `OFF` | Status allowed; invalid code rejected `401`; pending voter rejected `403`; valid voter allowed `200` | **PASS** |
| Credential mismatch on ballot submit | HTTP `403` blocked | **PASS** |
| Ballot secrecy (`GET /api/results` unauthenticated) | HTTP `401` blocked | **PASS** |
| Super Admin-only device restriction control | Delegated admin received `403` (`SUPER_ADMIN_REQUIRED`) on toggle & device list | **PASS** |
| Device restriction `ON` | Unregistered `403`; spoofed header `403`; enrolled device `200`; revoked device immediately blocked `403` | **PASS** |

---

## C. Election Integrity Results

### C.1 Final Staging Database Reconciliation *(Measured)*

| Reconciliation Check | Expected | Actual | Variance |
| :--- | ---: | ---: | ---: |
| Total synthetic voters | 16,080 | 16,080 | **0** |
| Voters marked `hasVoted: true` | 16,080 | 16,080 | **0** |
| Voters marked `accessRevoked: true` | 16,080 | 16,080 | **0** |
| Voters with complete 3-position ballot | 16,080 | 16,080 | **0** |
| Voters with partial ballot (`< 3` votes) | 0 | 0 | **0** |
| Vote distribution per voter | `[{ "_id": 3, "voters": 16080 }]` | `[{ "_id": 3, "voters": 16080 }]` | **0** |
| Total `Vote` records | 48,240 | 48,240 | **0** |
| Missing / Extra / Duplicate votes | 0 / 0 / 0 | 0 / 0 / 0 | **0** |
| Voter completion discrepancies | 0 | 0 | **0** |
| Real SMS sent (`SmsDeliveryLog`) | 0 | 0 (`1,870` `not_configured` logs) | **0** |
| `AuditLog` rows written | — | `35,472` *(see Finding #3)* | — |

### C.2 `GET /api/results` Exact Tally Reconciliation *(Measured)*

`GET /api/results` returned HTTP `200` with `totalRegisteredVoters: 16,080`, `votersVoted: 16,080`, `electionBallotsCast: 16,080`, `positionVotesCast: 48,240`, `turnoutPct: 100`, `apiTallyTotal: 48,240`, and **`0` count mismatches** against MongoDB:

| Position | Candidate | API & DB Votes | Position Total | Reported `sharePct` | True Position Share\* | Match |
| :--- | :--- | ---: | ---: | ---: | ---: | :---: |
| President | Candidate 1 | 5,433 | 16,080 | 11.3% | 33.8% | Exact count |
| President | Candidate 2 | 5,319 | 16,080 | 11.0% | 33.1% | Exact count |
| President | Candidate 3 | 5,328 | 16,080 | 11.0% | 33.1% | Exact count |
| Vice President | Candidate 1 | 5,312 | 16,080 | 11.0% | 33.0% | Exact count |
| Vice President | Candidate 2 | 5,398 | 16,080 | 11.2% | 33.6% | Exact count |
| Vice President | Candidate 3 | 5,370 | 16,080 | 11.1% | 33.4% | Exact count |
| Secretary General | Candidate 1 | 5,405 | 16,080 | 11.2% | 33.6% | Exact count |
| Secretary General | Candidate 2 | 5,429 | 16,080 | 11.3% | 33.8% | Exact count |
| Secretary General | Candidate 3 | 5,246 | 16,080 | 10.9% | 32.6% | Exact count |
| **Total** | **9 Candidates** | **48,240** | **48,240** | — | — | **0 mismatches** |

\* See Finding #4: `sharePct` is calculated by dividing candidate votes by election-wide `positionVotesCast` (`48,240`) rather than that position's vote total (`16,080`).

### C.3 Production Isolation & Cleanup Verification *(Measured)*

| Collection | Production Before | Production After Reconcile | Production After Cleanup | Status |
| :--- | ---: | ---: | ---: | :---: |
| `Voter` | 16,080 | 16,080 | 16,080 | Unchanged |
| `Vote` | 0 | 0 | 0 | Unchanged |
| `Admin` | 3 | 3 | 3 | Unchanged |
| `Election` | 1 | 1 | 1 | Unchanged |
| `Position` | 3 | 3 | 3 | Unchanged |
| `Candidate` | 3 | 3 | 3 | Unchanged |
| `AuditLog` | 41 | 41 | 41 | Unchanged |
| `SmsDeliveryLog` | 35 | 35 | 35 | Unchanged |

- **Staging cleanup:** `node tests/load/run-fullscale-suite.mjs --phase=cleanup` dropped **`13` staging collections** (`ok: true`, `remainingCols: 0`, `remainingDocs: 0`) and removed temporary `/tmp/fullscale-*.json` state files.
- **Live server check:** `GET http://127.0.0.1:3000/api/health` returned **HTTP `200`** (`{"ok":true,"configured":true,"service":"SecureVote API"}`).

---

## D. Infrastructure Findings

- **Primary Bottleneck — Cross-Region RTT + Connection Pool:** MongoDB Atlas ping RTT measured **`87.65 ms`**. With `maxPoolSize: 50` and multi-statement replica-set transactions requiring multiple sequential round trips per ballot, `txCommitLatency.p95` climbed from `83–94 ms` (`c ≤ 50`) to `853–1,008 ms` (`c ≥ 100`). Every HTTP 500 under spike load traced to `waitQueueTimeoutMS: 10,000 ms` pool checkout exhaustion—never to MongoDB crashes or CPU starvation.
- **Node.js Runtime Headroom:** Even at `c = 5,000`, event-loop delay P99 stayed at `50.14 ms` and total CPU usage stayed at `9.85%` of 4 cores (`39.38%` single-core equiv). During 15 sustained waves (`c = 150`), CPU hovered around `3.66–4.76%` of 4 cores (`14.64–19.05%` single-core equiv), and RSS stabilized at `274–352 MB`.
- **Peak Memory Under Spikes:** At `c = 5,000`, Node RSS rose from `195.82 MB` to `718.53 MB` due to queued HTTP/promise closures waiting on MongoDB pool checkouts (`heapUsed` remained `51.61 MB`, confirming buffers/sockets/driver queues held the spike memory).
- **MongoDB Stability:** Zero server-side command errors (`commandsFailed: 0`) and zero transient transaction errors (`transientErrors: 0`) across the entire test suite. Atlas least-privilege permissions correctly disallowed `dropDatabase` and `serverStatus` while allowing collection-level operations.
- **Background Job Contention:** Fire-and-forget `sms_verification` and audit-flush jobs execute against the same 50-connection pool as voting transactions and do not drain gracefully before exit.

---

## E. Issues Discovered

| # | Issue | Severity | Root Cause | Voting Impact | Recommended Fix |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Pool & Cross-Region RTT Saturation at `c ≥ 500`** | **High** | `maxPoolSize: 50` + `waitQueueTimeoutMS: 10,000 ms` + `87.65 ms` Atlas RTT + multi-round-trip transactions saturate the queue (~`657 bpm` ceiling). | At `c ≥ 500` bursts, voters experience 10–35 s waits, timeouts, and HTTP 500s on auth/positions/submit. | Co-locate backend in the same cloud region as Atlas; tune pool size to cluster tier; add concurrency admission control (`503 Retry-After`). |
| 2 | **Orphaned In-Flight Transactions After Client Timeout** | **High** | Express continues executing handler DB work after a client socket times out/aborts. In `c=500` and spikes, **936+ voters** saw client errors even though their ballots committed atomically afterward. | Voters may believe their vote failed, retry, or cause cascading queue spillover into subsequent requests. | Add request-abort guards before starting `$transaction`; keep client retry wired directly to `POST /api/ballots/confirm` + idempotent `submissionId` (already protects against duplicates). |
| 3 | **`Setting.auditLogging: false` Is Ignored** | **Medium** | `logAudit()` in `backend/src/server.js` does not honor `settings.auditLogging`. Despite staging mirroring `auditLogging: false`, **`35,472` `AuditLog` rows** were persisted. | Unnecessary write load and pool contention during peak voting (~2.2 extra log writes per ballot). | Gate non-security-critical audit writes behind `settings.auditLogging` (while preserving mandatory security/access events if desired). |
| 4 | **Candidate `sharePct` Denominator Bug in `GET /api/results`** | **Medium** | `GET /api/results` divides each candidate's votes by election-wide `positionVotesCast` (`48,240`) instead of that position's total votes (`16,080`). | Reports `~10.9%–11.3%` instead of the true `~32.6%–33.8%` share in a 3-position race (raw vote counts remain 100% exact). | Compute `sharePct` per position using the sum of votes cast for that position (`position.votesCast`). |
| 5 | **In-Memory SMS Queue Drops Jobs & Contends With Voting Pool** | **Medium** | `enqueueConcurrentJob("sms_verification", ...)` is in-memory and runs post-response using the shared pool. Only `1,870` `SmsDeliveryLog` rows persisted out of `16,080` ballots; shutdown triggered `MongoClientClosedError` / `MongoExpiredSessionError`. | Lost confirmation SMS logs on restart/crash and background contention during peak submit traffic. | Move SMS delivery to a durable queue/collection with a dedicated worker/pool and drain gracefully on `SIGTERM`/`SIGINT`. |
| 6 | **Pre-Transaction Reads Compete for Pool Under Saturation** | **Low–Medium** | `submitFullBallot` executes `voter.findUnique` and `vote.findMany` in parallel before `$transaction`, consuming extra pool checkouts during congestion. | Amplifies pool wait depth when concurrency exceeds `maxPoolSize`. | Consolidate pre-checks or bound concurrent `submit` handlers with a semaphore sized below `maxPoolSize`. |

---

## F. Recommendations (Prioritized)

1. **Co-locate backend & MongoDB Atlas in the same region (P0):** Reducing RTT from `87.65 ms` to `< 2–5 ms` should cut per-transaction wall-clock hold time dramatically and multiply throughput *without* sacrificing ACID safety.
2. **Add bounded admission control & fast fail (P0):** Cap concurrent heavy voting/auth operations (e.g., semaphore aligned with pool capacity) and immediately return `503 Service Unavailable` with `Retry-After` jitter instead of allowing `1,000–3,000` waiters to stall for 10–35 s and pile up orphaned transactions.
3. **Fix `GET /api/results` `sharePct` calculation (P1):** Divide candidate votes by the **position's** total votes (`16,080`), not total election `positionVotesCast` (`48,240`).
4. **Check `req.destroyed` / `AbortSignal` before `$transaction` (P1):** Prevent timed-out HTTP requests from starting new MongoDB transactions after the client has disconnected. Retain `POST /api/ballots/confirm` + idempotent `submissionId` UX so voters who *do* time out mid-commit see `"Your vote was already recorded."`
5. **Honor `settings.auditLogging` & isolate background writes (P1):** Respect the configured `auditLogging` flag and separate SMS/audit flush writes into a durable queue with a small dedicated MongoDB pool and graceful shutdown draining.
6. **Tune MongoDB pool & observe Atlas server metrics (P2):** After co-location, benchmark `maxPoolSize` (`50`, `100`, `150`) alongside Atlas M-tier CPU/IOPS metrics (not exposed to the least-privilege app user).

---

## G. Final Capacity Assessment

> This section explicitly separates **Measured Results** from **Engineering Estimates**.

### Measured Results (Observed Directly on Current Cross-Region Atlas Setup)

- **Zero-error simultaneous full-workflow burst:** Up to **200 concurrent voters** (`100%` success, `0` errors, submit P95 `10.87 s`).
- **Sustained error-free wave capacity:** **`150` concurrent voters** across `15` consecutive waves (`13,171` voters, `20.04` min), averaging **`657.22` ballots/min** (peak **`672.40` ballots/min**), **`0` errors**, **`0` pool checkout failures**, submit P95 **`9.89–13.00 s`**.
- **Single-burst saturation threshold:** **≥ 500 concurrent voters** triggers pool queue exhaustion (`waitQueuePeak: 957`), 35 s client timeouts, and cascading HTTP 500s at `c ≥ 1,000`.
- **Integrity under extreme overload:** Even with `936+` orphaned timeout/500 commits during `c = 500–5,000` stress tests, final reconciliation across all **`16,080` voters** achieved **`48,240 / 48,240` exact votes**, **`0` duplicates**, and **`0` partial ballots**.

### Estimates (Projections — Not Directly Measured)

- **Full `16,080`-voter election completion time (current infra, paced at `c ≤ 150`):** **~24–27 minutes** (*estimate: `16,080 ÷ 657.22 bpm = 24.5 min`, plus user think time in real voting*).
- **Recommended safe operating capacity (current infra):** **50–100 concurrent active submitters** (or **~300–550 ballots/min** with comfortable latency headroom of `< 3–7 s` P95) and hard burst ceiling of **150 concurrent submitters** (`~650 bpm`, `10–13 s` P95).
- **Post-optimization headroom (same-region Atlas `< 5 ms` RTT + admission control):** *Estimated* multi-fold increase in sustained throughput (exact figure **must be re-measured** after region co-location and pool tuning, as Atlas tier CPU/IOPS limits were not visible to the app DB user).

### Readiness Verdict

**Can SecureVote handle all 16,080 registered voters currently in MongoDB?**

- **YES — in normal/paced election traffic (`≤ 150` concurrent voters, `~600–670` ballots/min):** Proven with **100.00% ballot integrity**, **0 lost/duplicate/partial votes**, **0% error rate** across `13,171` consecutive wave voters, and exact tally reconciliation (`48,240 / 48,240`).
- **NO — as an unthrottled single-second spike of `500+` simultaneous ballot submissions on the current cross-region 50-connection pool:** Requires same-region Atlas co-location and request admission control before guaranteeing low-error performance under extreme flash crowds.
