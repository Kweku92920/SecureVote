# SECUREVOTE — Real MongoDB Atlas Load, Stress, Spike & Integrity Test Report

**Test Date:** 2026-12-26 (UTC: `2026-12-26T23:52Z – 2026-12-27T00:02Z`)  
**Target:** Real Express 5 backend (`backend/src/server.js`) connected to the **actual MongoDB Atlas cluster** (`mongodb+srv://`, MongoDB `8.0.40`, Replica Set, real multi-document ACID transactions)  
**Isolation:** Dedicated staging database `securevote_loadtest_staging` on the Atlas cluster (**production DB strictly untouched**, `adminCount: 3` verified unchanged after all runs; **zero real SMS sent** — `ARKESEL_API_KEY` and webhook vars stripped)  
**Cleanup Verified:** `remainingCols=0, remainingDocs=0` after every vote/stress phase (`12/12` collections dropped).  
**Credentials / Hostnames:** Strictly omitted from this report and all scripts/logs.

---

## 1. Executive Summary

| Metric | Real MongoDB Atlas (Measured) | Prior In-Memory Baseline (Reference) |
|---|---|---|
| **Database Engine** | MongoDB Atlas `8.0.40` (Replica Set, `tx=true`) | Local in-memory adapter (`tx=false`) |
| **Network RTT (`ping`)** | **82.66 ms** (cross-region) | `< 0.1 ms` (local RAM) |
| **Connection Pool** | `maxPoolSize: 50`, `minPoolSize: 5`, `waitQueueTimeoutMS: 10,000 ms` | N/A |
| **Portal Access (`GET /login/voter`)** | **2,000 concurrent**, `0%` errors, **508–759 req/s**, p95 `3.70 s` @ 2,000 | 2,000+, no DB involved |
| **Voter Auth (`POST /api/auth/voter`)** | **500 concurrent** @ `0%` errors (`83.1 req/s`, p95 `4.99 s`); **1,000** @ `0.2%` timeout (`93.0 req/s`, p95 `9.81 s`)* | Higher (no network RTT) |
| **Ballot Load (`GET /api/positions/active`)** | **1,000 concurrent**, `0%` errors, **124–127 req/s**, p95 `7.96 s` @ 1,000 | Higher (no network RTT) |
| **Vote Submission (4-position atomic ballot)** | **200 concurrent** @ `0%` errors (**906.5 ballots/min**, p95 `12.38 s`) | 1,000/1,000 (local O(N²) CPU) |
| **Vote Submission Collapse Point** | **500 concurrent**: `17.2%` HTTP 500 (`414/500`, `poolCheckOutFailures=86`); **1,000 concurrent**: `58.4%` HTTP 500 (`416/1000`, `poolCheckOutFailures=1054`) | Not pool-bound |
| **Vote Integrity Under Collapse** | **100% EXACT** (`1,656/1,656` @ c=500; `1,664/1,664` @ c=1000; **0 lost, 0 partial, 0 duplicate**) | Exact |
| **Spike Test (`100→500→1000→2000→100`)** | **100% success** (`0` errors across all 5 waves; p95 `12.70 s` @ 2,000; recovered cleanly) | Passed |
| **Sustained Endurance (61.42 s, 25 VUs)** | **3,180/3,180 ok** (`0%` errors), `51.8 req/s`, `203.2 ballots/min`, `832/832` rows, flat RSS (`236.5 → 238.0 MB`) | Shorter window |

*\*The `atlas_auth_1000` run used the initial harness socket-timeout handler (`req.on("timeout")`), which was later replaced with an explicit per-request timer (eliminating the stray client-side keep-alive timeout seen on `c=100`/`c=200` initial vote runs). Even without timeouts, p95 latency at `c=1,000` auth was `9.81 s` due to pool queuing (`waitQueuePeak=919`).*

### Capacity Verdict (Real Atlas Deployment, Current Code & Region)

- **Maximum Reliable Simultaneous Portal Users (tested):** **2,000** (`0%` error rate; CPU/RAM comfortable) — static HTML served from Express without touching MongoDB.
- **Maximum Reliable Simultaneous Auth / Ballot Loads (tested):** **500** (`0%` errors, p95 `3.9–5.0 s`) — **1,000** completes with `0%` errors on ballot loads, but p95 hits `8.0 s` (`poolPeak=50/50`, `waitQueuePeak=871`).
- **Maximum Reliable Simultaneous Complete Ballot Submissions (single burst, tested):** **200** (`0%` errors, `906.5 ballots/min`, p95 `12.38 s`). At **500+**, the default 50-connection pool and `10,000 ms` checkout queue timeout saturate, causing HTTP `500` responses (`MongoWaitQueueTimeoutError`).
- **Recommended Safe Operating Capacity (with `< 3–5 s` UX target):**
  - **Simultaneous ballot submits in-flight:** **25–50 voters** (p95 `3.9 s` @ 50)
  - **Sustained ballot submission rate:** **600–800 ballots/min** (~`10–13 ballots/sec`, leaving headroom for auth + ballot loads + audit writes)
  - **Simultaneous mixed portal/auth/ballot users:** **100–250 active voters** (keeps `poolPeak < 30/50` and p95 `< 2.1 s`)

---

## 2. Test Environment & Safety Verification

- **Host Container:** 4 vCPUs, 4.0 GiB RAM, Node.js `v22.24.0`, `ulimit -n = 25,000`.
- **Database:** Real MongoDB Atlas cluster (`mongodb+srv://`), server version **`8.0.40`**, Replica Set (`supportsTransactions: true`, `maxWireVersion: 25`), initial `connectMs: 782.18 ms`, baseline `pingRttMs: 82.66 ms`.
- **MongoDB Telemetry:** Atlas user is least-privilege (`serverStatus` returned authorization code `8000`), so **real client-side MongoDB Node Driver CMAP Pool & Command Monitoring** (`monitorCommands: true`) was attached to the exact backend pool settings (`maxPoolSize: 50`, `minPoolSize: 5`, `waitQueueTimeoutMS: 10,000 ms`).
- **Verified Production Indexes on Atlas:**
  - `Voter`: `_id_`, `phone_1` (unique), `secretCode_1` (unique)
  - `Election`: `_id_`, `status_1_createdAt_-1`
  - `Position`: `_id_`, `electionId_1_title_1` (unique), `electionId_1_order_1`
  - `Candidate`: `_id_`, `electionId_1`, `electionId_1_position_1`
  - `Vote`: `_id_`, `voterId_1_electionId_1_position_1` (unique), `electionId_1_candidateId_1_position_1`, `electionId_1_candidateId_1`, `voterId_1_electionId_1`
  - `Admin`: `_id_`, `username_1` (unique)
  - `AdminSession`: `_id_`, `tokenHash_1` (unique), `expiresAt_1`, `adminId_1`
  - `AuditLog`: `_id_`, `createdAt_-1`, `event_1_createdAt_-1`
- **Production Safety Guardrails:**
  - Script aborts if staging DB name matches production DB name.
  - All SMS env vars (`ARKESEL_API_KEY`, `ARKESEL_WEBHOOK_SECRET`, `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_API_KEY`) deleted in test processes.
  - Live port `3000` server verified untouched after testing: `GET /api/health` → `200`, `GET /api/auth/admin/setup-status` → `{"dbConfigured":true,"dbReachable":true,"envAdminConfigured":true,"adminCount":3,"needsSetup":false}`.

---

## 3. Measured Results

### A. Portal Access (`GET /login/voter`) — Static HTML, No DB

| Concurrency | OK / Total | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) | ELD p99 (ms) | RSS After (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0.0% | 431.62 | 143.41 | 220.66 | 222.40 | 13.55 | 209.77 |
| 200 | 200 / 200 | 0.0% | 612.83 | 182.68 | 307.02 | 314.67 | 53.74 | 213.54 |
| 500 | 500 / 500 | 0.0% | 635.94 | 401.84 | 719.82 | 747.23 | 97.39 | 239.80 |
| 1,000 | 1,000 / 1,000 | 0.0% | 759.47 | 626.79 | 1,214.84 | 1,255.25 | 155.19 | 265.33 |
| 2,000 | 2,000 / 2,000 | 0.0% | 508.46 | 1,208.06 | 3,697.30 | 3,806.32 | 94.70 | 303.05 |

### B. Voter Authentication (`POST /api/auth/voter`) — Real Atlas `secretCode_1` Unique Index

| Concurrency | OK / Total | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Mongo Ops | cmd p95 (ms) | Pool Peak | Wait Peak |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0.0% | 42.62 | 1,565.08 | 2,113.48 | 2,263.96 | 201* | 347 | 13 / 50 | 93 |
| 200 | 200 / 200 | 0.0% | 66.80 | 1,167.29 | 2,073.81 | 2,077.43 | 201 | 633 | 19 / 50 | 174 |
| 500 | 500 / 500 | 0.0% | 83.14 | 3,019.30 | 4,994.21 | 5,745.17 | 502 | 776 | 29 / 50 | 478 |
| 1,000 | 998 / 1,000 | 0.2% (2 TIMEOUT) | 92.96 | 4,967.45 | 9,808.06 | 9,869.78 | 1,002 | 983 | 43 / 50 | 919 |

*\*Cold-cache thundering herd discovered:* `auth_100` executed **`99` concurrent `findAndModify` calls** on the single `settings:system` document (`backend/src/server.js:165`) before the TTL cache populated! Subsequent tiers (`200`, `500`, `1,000`) executed `0` `findAndModify` calls.

### C. Ballot Loading & Isolation (`GET /api/positions/active?voterId=...`)

**Isolation Verification (PASS):**
- `positionCount`: `4`
- `voter0PresidentVoted`: `true`
- `voter1PresidentNotVoted`: `true`
- `piiLeaked` (`secretCode`, `phone`, voter name): `false`

| Concurrency | OK / Total | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Mongo Ops | cmd p95 (ms) | Pool Peak | Wait Peak |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0.0% | 90.64 | 184.38 | 263.80 | 1,070.99 | 101 | 89 | 45 / 50 | 55 |
| 200 | 200 / 200 | 0.0% | 109.70 | 776.31 | 1,741.64 | 1,742.67 | 200 | 895 | 47 / 50 | 99 |
| 500 | 500 / 500 | 0.0% | 126.97 | 1,943.55 | 3,913.27 | 3,915.48 | 500 | 910 | **50 / 50** | 365 |
| 1,000 | 1,000 / 1,000 | 0.0% | 124.10 | 4,002.69 | 7,957.17 | 7,964.84 | 1,000 | 917 | **50 / 50** | **871** |

### D. Simultaneous Complete 4-Position Ballot Submissions (`POST /api/ballots/submit`)

All waves ran against **real MongoDB Atlas replica-set multi-document ACID transactions** (`transactionsSupported: true`), using an explicit per-request timer (`REQUEST_TIMEOUT_MS=120,000`).

| Concurrency | OK / Total | HTTP 500 | Error % | Elapsed (s) | Ballots/min | p50 (ms) | p95 (ms) | p99 (ms) | >10 s | Pool Peak | Wait Peak | Pool Checkout Fails | DB Vote Rows / Expected | Audit Rows | Exact Match | API Match |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:| :---: | :---: |
| **50** | **50 / 50** | 0 | **0.0%** | 4.90 | 612.59 | 3,752.02 | 3,916.49 | 4,892.28 | 0 | 16 / 50 | 92 | 0 | 200 / 200 | 102 | YES | YES |
| **100** | **100 / 100** | 0 | **0.0%** | 7.46 | 804.66 | 6,441.97 | 7,294.48 | 7,445.75 | 0 | 28 / 50 | 163 | 0 | 400 / 400 | 202 | YES | YES |
| **200** | **200 / 200** | 0 | **0.0%** | 13.24 | **906.52** | 11,423.99 | 12,384.24 | 12,401.67 | 185 | 42 / 50 | 323 | 0 | 800 / 800 | 402 | YES | YES |
| **500** | 414 / 500 | **86** | **17.2%** | 28.91 | 859.25 | 26,841.65 | 28,799.00 | 28,841.24 | 500 | **50 / 50** | 958 | **86** | 1,656 / 1,656 | 830 | **YES** | **YES** |
| **1,000** | 416 / 1,000 | **584** | **58.4%** | 30.04 | 830.84 | 13,387.55 | 29,088.67 | 29,943.81 | 1,000 | **50 / 50** | **1,918** | **1,054** | 1,664 / 1,664 | 834 | **YES** | **YES** |

**Key integrity checks across all 5 tiers:**
- `lostVotes`: **0** | `partialBallots`: **false** | `duplicateVotes`: **0**
- `auditLogRows`: exact `2 + (2 × committed ballots)` on every single tier (`102, 202, 402, 830, 834`)
- `dupRejectStatus` / `idempReplayStatus`: **`409` / `200` (`alreadyRecorded: true`)** at `c=50, 100, 200, 500`. At `c=1000`, voter #0 was one of the 584 cleanly rolled-back transactions, so the post-wave `dup` probe legitimately committed (`201`) and the immediate replay returned `409` — double-confirming clean atomic rollback.
- **Note on `gt30s`:** `0` requests exceeded `30 s` across all tiers only because `waitQueueTimeoutMS: 10,000 ms` killed saturated checkouts between `11–29 s` with HTTP `500`.
- **Atlas throughput ceiling (ASCII chart):**
```text
Ballot Commit Rate (ballots/min) vs Simultaneous Burst
  c=50   | ████████████████████                 613/min  (0.0% err)
  c=100  | ███████████████████████████          805/min  (0.0% err)
  c=200  | ██████████████████████████████       907/min  (0.0% err)  <-- peak
  c=500  | ████████████████████████████         859/min  (17.2% err, pool full)
  c=1000 | ███████████████████████████          831/min  (58.4% err, pool full)
```
- **Pool contention note:** At `c=1000`, the live driver monitor recorded `insert:112` (MongoDB `WriteConflict`, 36 events) and `abortTransaction:251` (`NoSuchTransaction`, 36 events) as colliding transactions unwound — zero corrupt or partial rows persisted.

*(Initial `c=100`/`c=200` run before replacing `req.on("timeout")` with an explicit per-request timer saw 1 bogus client-side `4,010 ms` keep-alive timeout each while all ballots still committed; re-running with the clean timer confirmed `0/100` and `0/200` failures.)*

### E. Spike & Recovery Test (80% Ballot Loads, 20% Portal Access)

| Wave | Concurrency | OK / Total | Error % | RPS | p50 (ms) | p95 (ms) | Pool Peak | Wait Peak | RSS After (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Ramp 1 | 100 | 100 / 100 | 0.0% | 97.21 | 375.17 | 808.26 | 10 / 50 | 64 | 201.28 |
| Ramp 2 | 500 | 500 / 500 | 0.0% | 126.11 | 1,151.93 | 3,663.89 | 20 / 50 | 318 | 221.92 |
| Ramp 3 | 1,000 | 1,000 / 1,000 | 0.0% | 142.36 | 2,754.88 | 6,790.91 | 34 / 50 | 607 | 260.80 |
| Peak | 2,000 | 2,000 / 2,000 | 0.0% | 145.45 | 4,909.70 | 12,702.78 | **50 / 50** | 1,195 | 343.95 |
| Recovery | 100 | 100 / 100 | 0.0% | 46.45 | 2,086.81 | 2,145.58 | 50 / 50 | 110 | 348.49 |

All 5 waves returned `0` errors; recovery latency remained ~`2.1 s` briefly while the saturated 50-connection pool drained.

### F. Real Atlas Failure & Concurrency Integrity Tests

| Scenario | Attempts | HTTP Statuses | DB Vote Rows | Result |
|---|---:|---|---:| :---: |
| **Concurrent double-click (1 voter)** | 10 | `[201, 409×9]` | 4 | **PASS** |
| **Concurrent idempotent retry (same `submissionId`)** | 5 | `[201, 200×4]` | 4 | **PASS** |
| **Partial ballot (`2` of `4` positions)** | 1 | `[400]` | 0 | **PASS** |

Driver command monitoring during the 10-way concurrent double-click observed real Atlas `WriteConflict` (`insert:112`: 19) and clean transaction aborts (`abortTransaction:251`: 32), enforcing strict single-vote atomicity.

### G. Sustained Endurance Test (61.42 s, 25 Mixed Virtual Users)

- **Workload:** 5 VUs continuously submitting 4-position ballots + 20 VUs alternating `POST /api/auth/voter` and `GET /api/positions/active`.
- **Totals:** `3,180 / 3,180` succeeded (**0.0% error rate**), `51.78 req/s`, `203.2 ballots/min`, `208` ballots accepted, **`832 / 832` vote rows (`exactMatch: true`)**, `1,918` audit log rows, `smsQueueDrain: 307.7 ms`.
- **MongoDB Driver:** `4,796 / 4,796` commands succeeded (`0` failed, `0` checkout failures), `cmdP50: 86 ms`, `cmdP95: 874 ms`, `poolPeakActive: 36 / 50`, `poolWaitQueuePeak: 2`, `eldP99: 20.71 ms`.

| Window (s) | Reqs | p50 (ms) | p95 (ms) | RSS (MB) | Heap (MB) | Votes Cumulative | Pool Active |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 10.04 | 536 | 128.14 | 1,083.80 | 236.54 | 26.44 | 35 | 29 |
| 20.04 | 541 | 116.43 | 1,135.95 | 237.94 | 34.67 | 70 | 30 |
| 30.06 | 513 | 108.81 | 1,145.94 | 237.06 | 32.44 | 101 | 26 |
| 40.06 | 520 | 116.67 | 1,094.31 | 238.41 | 35.16 | 136 | 25 |
| 50.08 | 526 | 113.02 | 1,131.47 | 240.68 | 26.26 | 171 | 29 |
| 60.08 | 536 | 123.60 | 1,136.89 | 238.04 | 40.33 | 206 | 10 |

**Verdict:** Flat throughput (`513–541 reqs/10 s`), flat p95 (`1.08–1.15 s`), and flat memory (`+1.5 MB` RSS delta over 60 s) — zero leak signals observed in the 61 s window.

---

## 4. Measured vs. Estimated vs. Not Tested

### Strictly Measured (This Report)
- All portal, auth, ballot-load, ballot-submit (`50–1000`), spike (`100–2000–100`), failure/recovery, and `61.42 s` endurance metrics above ran against the real MongoDB Atlas replica set (`securevote_loadtest_staging`).
- Real driver telemetry (`commandByName`, `poolPeakActive`, `poolWaitQueuePeak`, `poolCheckOutFailures`, `failedCommands`).

### Estimated / Projected (Not Measured Directly)
- **Colocating app & Atlas in the same region** (cutting `82.66 ms` RTT to `~1–3 ms`) is *estimated* to cut per-ballot serial transaction latency by roughly `5×–15×` and raise throughput from `~907 ballots/min` toward several thousand ballots/min (dependent on Atlas cluster tier CPU/IOPS).
- **Increasing `MONGO_MAX_POOL_SIZE`** alone helps burst absorption only up to Atlas cluster connection/CPU limits; raising it without matching tier sizing can increase `WriteConflict` and queuing inside Atlas.

### Explicitly NOT Tested
- **15-minute, 30-minute, and 60-minute endurance tests** (105 minutes total cannot execute inside an interactive session). Run from a staging runner using:
  - `ENDURANCE_SECONDS=900 node tests/load/run-atlas-suite.mjs --phase=stress` (15 min)
  - `ENDURANCE_SECONDS=1800 node tests/load/run-atlas-suite.mjs --phase=stress` (30 min)
  - `ENDURANCE_SECONDS=3600 node tests/load/run-atlas-suite.mjs --phase=stress` (60 min)
  - Or with k6: `SCENARIO=endurance ENDURANCE_MINUTES=15|30|60 BASE_URL=<staging-url> k6 run tests/load/securevote.k6.js`
- **Live Arkesel SMS provider throughput / rate limits** (deliberately disabled for safety).
- **Multi-instance horizontal scaling / Vercel cold starts** (single Node process tested).
- **Atlas server-side CPU/RAM/IOPS charts** (`serverStatus` blocked by least-privilege DB user, code `8000`; inspect directly in Atlas Metrics UI during extended staging runs).

---

## 5. Bottlenecks & Prioritized Optimizations

1. **Cross-Region Latency + Cold Connection Growth (`CRITICAL` — Primary Throughput Ceiling):**
   - `82.66 ms` RTT × `~6–8` sequential commands per ballot transaction sets a hard floor of `~600 ms` per ballot, holding pool connections open and capping throughput at **~907 ballots/min (~15 ballots/sec)** regardless of CPU (`CPU` stayed only `16–25%` of 1 core!).
   - Opening new TLS connections to Atlas takes `~800 ms`, which caused `waitQueuePeak=919` even when `poolPeakActive` was only `43/50`.
   - **Fix:** Colocate app hosting and Atlas in the **same cloud region**, and pre-warm `MONGO_MIN_POOL_SIZE` (e.g., `20–30`) before election open.
2. **Pool Exhaustion Under Bursts (`HIGH`):**
   - `maxPoolSize: 50` + `waitQueueTimeoutMS: 10,000 ms` directly caused `17.2%` HTTP 500s at `c=500` (`poolCheckOutFailures=86`) and `58.4%` HTTP 500s at `c=1,000` (`poolCheckOutFailures=1,054`).
   - **Fix:** Combine region colocation with **request admission control / client retry with jitter** (so excess ballots return `429 Retry-After` instead of `500`), and size `MONGO_MAX_POOL_SIZE` to match your Atlas cluster tier's max connections and CPU.
3. **Cold-Cache Thundering Herd on `settings:system` (`MEDIUM`):**
   - First `100` concurrent logins fired `99` redundant `findAndModify` upserts on the single `Setting` document (`backend/src/server.js:165`).
   - **Fix:** Add **single-flight promise coalescing** around cached reads (share the in-flight DB promise across concurrent callers on a cache miss).
4. **No HTTP Rate Limiting / Per-Request `cors()` Middleware (`MEDIUM`):**
   - `backend/src/server.js` has no rate limiting on `/api/auth/voter` or `/api/ballots/submit`, and instantiates `cors()` per request.
   - **Fix:** Hoist `cors()` once at startup and add per-IP / per-voter rate limiting plus a bounded concurrency semaphore on `/api/ballots/submit`.
5. **Voter Authorization Token (`SECURITY — HIGH`):**
   - `GET /api/positions/active?voterId=...` and `POST /api/ballots/submit` trust the caller-supplied `voterId` rather than verifying a signed server-issued voter session cookie/token.
   - **Fix:** Issue an `HttpOnly`, `SameSite=Lax` signed voter session token on `POST /api/auth/voter` and verify it on ballot read/submit routes.
6. **Results & Podium Scaling (`MEDIUM` for large elections):**
   - `GET /api/results` and `podiumService.js` load full `Vote`/`Voter` sets into Node.js memory to compute counts.
   - **Fix:** Use MongoDB aggregation pipelines (`$group` + `$count`) for tallies and distinct voter counts.
7. **Node.js `keepAliveTimeout` (`LOW–MEDIUM` behind proxies/load balancers):**
   - Express inherits Node's `5 s` default `keepAliveTimeout`, which can race keep-alive proxies/clients.
   - **Fix:** Set `server.keepAliveTimeout = 65_000` and `server.headersTimeout = 66_000`.

---

## 6. Raw Result Artifacts

- `/tests/load/atlas-reads.json` — Portal (`100–2000`), Auth (`100–1000`), Ballot Load (`100–1000`), isolation & index metadata.
- `/tests/load/atlas-votes-50_100_200.json` — Clean timer ballot submits `c=50, 100, 200`.
- `/tests/load/atlas-votes-500.json` — Ballot submit collapse test `c=500`.
- `/tests/load/atlas-votes-1000.json` — Ballot submit collapse test `c=1,000`.
- `/tests/load/atlas-stress.json` — Spike (`100→500→1000→2000→100`), failure/recovery, and `61.42 s` endurance test.
- `/tests/load/run-atlas-suite.mjs` — Reproducible isolated Atlas staging load runner (always cleans up `securevote_loadtest_staging`).
