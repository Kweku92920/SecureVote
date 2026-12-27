# SecureVote — Auth Fix & Comprehensive Concurrency, Load, and Stress Test Report

**Executed:** 2026-12-26 (UTC)  
**Target:** Isolated local instance of the actual SecureVote Express 5 backend (`backend/src/server.js`) with synthetic elections and synthetic voters only  
**Tooling:** Custom high-concurrency Node.js HTTP keep-alive benchmark harness (`tests/load/run-load-suite.mjs`) + staging-ready k6 script (`tests/load/securevote.k6.js`)

> **Note:** This file documents the **initial in-memory baseline**. For the production-realistic **real MongoDB Atlas replica-set load, stress, spike, failure/recovery, and endurance test results**, see **`tests/load/ATLAS_LOAD_TEST_REPORT.md`**.

---

## 1. Executive Summary

### Admin Authentication Fix (`/api/auth/admin/me` 401)
1. **Root cause 1 — Spurious 401 on unauthenticated startup:** `frontend/src/App.jsx` unconditionally called `GET /api/auth/admin/me` on every fresh load (including `/login/voter` and `/login/admin`). Because `/api/auth/admin/me` properly enforces auth by returning `401 Unauthorized`, every unauthenticated visit logged a 401 error.
   - **Fix:** Added non-sensitive `GET /api/auth/admin/session` returning `200 { authenticated: false, user: null }` when signed out (or `200 { authenticated: true, user }` when a valid session exists), and switched startup session restoration in `frontend/src/App.jsx` to call it. **`GET /api/auth/admin/me` remains strictly protected (`401` when unauthenticated).**
2. **Root cause 2 — HTTPS/cookie flag mismatch:** `isHttpsRequest()` in `backend/src/authService.js` previously defaulted to `process.env.NODE_ENV === "production"`, which could mark cookies `Secure` on plain HTTP localhost requests (causing browsers to drop cookies and fail session persistence on refresh) or miss HTTPS when only `Origin`/`Referer` indicated HTTPS.
   - **Fix:** Updated `isHttpsRequest()` to inspect `X-Forwarded-Proto`, `req.secure`, and `Origin`/`Referer` scheme accurately. Preserved `HttpOnly; SameSite=None; Secure; Partitioned` over HTTPS for iframe compatibility and `HttpOnly; SameSite=Lax` over plain HTTP localhost.
3. **Cache hardening:** Added `Cache-Control: no-store, private` to all admin auth endpoints (`/setup`, `/admin`, `/logout`, `/session`, `/me`).
4. **Verification:** All 14 auth/cookie/CSRF/logout checks passed against the running Express app.

### Verified Voting Capacity Summary (Isolated In-Memory Adapter)
- **Measured Max 0%-Error Portal Access:** **2,000** concurrent users (1,000 with p95 ~1.18s; 2,000 with p95 ~3.53s)
- **Measured Max 0%-Error Voter Auth:** **2,000** concurrent users (1,000 with p95 ~886ms; 2,000 with p95 ~3.49s)
- **Measured Max 0%-Error Ballot Loading:** **2,000** concurrent users (1,000 with p95 ~780ms; 2,000 with p95 ~3.16s)
- **Measured Max 0%-Error Simultaneous Complete 4-Position Ballots:** **1,000** simultaneous voters (`4,000/4,000` vote rows committed, `0` lost, `0` duplicates, `0` partial ballots, `100%` tally match)
- **Peak Measured Vote Submission Rate:** **30,248 ballots/min** at `c=25` (p95 `48.5ms`) — degrading to **3,378 ballots/min** at `c=1,000` (p95 `15.9s`) due to the in-memory transaction snapshot bottleneck described in Section 7
- **Recommended Safe Operating Capacity (current single-instance Node.js):**
  - Portal / Auth / Ballot Loading: **500–1,000 simultaneous users** (keeps p95 < 1.2s, 0% errors)
  - Simultaneous Vote Burst: **100–200 concurrent ballot submits** (keeps p95 < 850ms, 14,500–22,500 ballots/min)
- **Degradation / Failure Thresholds:**
  - Latency knee begins at **c = 1,000–2,000** for reads/auth and **c = 200** for vote writes (in-memory adapter)
  - Significant errors/timeouts begin at **c = 5,000** (12.3%–15.4% failures on single-process Node.js)

> **CRITICAL DISTINCTION:** All numbers below are **ACTUAL MEASURED** results against the real Express 5 stack running with the **in-memory database adapter** inside an isolated test process. External **MongoDB Atlas** network latency, replica-set transaction locks, and multi-instance deployments were **NOT** tested here because no `DATABASE_URL`/`MONGODB_URI` is configured in this environment. Use `tests/load/securevote.k6.js` on an isolated MongoDB-backed staging server to validate real Atlas throughput.

---

## 2. Test Environment & Safety

| Property | Value |
|---|---|
| Runtime | Node.js `v22.24.0` (`linux-x64`) |
| CPU / RAM | 4 vCPUs / 4.0 GiB RAM (0 swap) |
| Open File Limit (`ulimit -n`) | `25,000` |
| Ephemeral Port Range | `16000–65535` |
| Server Mode | Isolated `http.createServer(app)` on `127.0.0.1:0`, `VERCEL=1`, `NODE_ENV=production` |
| Database | Isolated in-memory adapter (`globalThis.__securevoteMemoryDb` in test process only) |
| Test Election | 1 active synthetic election, 4 positions (`President`, `Vice President`, `Secretary General`, `Treasurer`), 3 candidates each (12 candidates) |
| Safety Controls | Zero real voter accounts, zero production DB touches, zero SMS sent, zero impact on live port 3000 |

### Existing Architecture Inspected
- **MongoDB Pool Config (`backend/src/prisma.js`):** `maxPoolSize = 50` (env `MONGO_MAX_POOL_SIZE`), `minPoolSize = 5`, `waitQueueTimeoutMS = 10,000`, `serverSelectionTimeoutMS = 8,000`, `connectTimeoutMS = 8,000`, `retryWrites = true`.
- **Indexes defined for MongoDB:** Unique `(phone)`, `(secretCode)` on `Voter`; unique `(electionId, title)` on `Position`; unique `(voterId, electionId, position)` on `Vote`; compound `(electionId, candidateId)`, `(electionId, candidateId, position)`, `(voterId, electionId)` on `Vote`; TTL `(expiresAt)` on `AdminSession`; `(createdAt: -1)` on `AuditLog`.
- **Transactions:** `submitFullBallot()` wraps `vote.createMany` + `voter.update` inside `prisma.$transaction(...)` with automatic fallback if standalone MongoDB lacks replica-set support.
- **Caching (`backend/src/cacheService.js`):** In-memory TTL map (`20s` default); `positions:active` caches public race definitions (zero voter PII). Vote submission invalidates `elections:` and `results:` prefixes.
- **Background Jobs (`backend/src/jobQueue.js`):** Bounded concurrent pool (`concurrency: 6`) for SMS verification; batched async audit log writer (`batchSize: 25`, `flushInterval: 500ms`, `maxBuffer: 2,000`).
- **Rate Limits / HTTP Timeouts:** **No application-level rate limiting middleware exists** in `backend/src/server.js`. Default Node.js HTTP server timeouts apply.

---

## 3. Admin Authentication Verification Results (Measured)

| Check | Expected | Measured | Status |
|---|---|---|---|
| Unauthenticated `GET /api/auth/admin/me` | `401` + `no-store` | `401` (`no-store, private`) | PASS |
| Unauthenticated `GET /api/auth/admin/session` | `200`, `authenticated: false` | `200`, `authenticated: false` | PASS |
| First-run `POST /api/auth/admin/setup` | `201` + `HttpOnly` cookie | `201`, `HttpOnly=true`, `Secure=false` (HTTP localhost) | PASS |
| HTTPS Proxy `POST /api/auth/admin` (`X-Forwarded-Proto: https`) | `SameSite=None; Secure; Partitioned` | All 3 attributes present | PASS |
| `GET /api/auth/admin/me` (Cookie only) | `200` | `200` | PASS |
| `GET /api/auth/admin/me` (Bearer only) | `200` | `200` | PASS |
| `GET /api/auth/admin/session` (Cookie only) | `200`, `authenticated: true` | `200`, `authenticated: true` | PASS |
| `POST /api/auth/admin/logout` (Cookie, no CSRF header/Origin) | `403` | `403` | PASS |
| `POST /api/auth/admin/logout` (Cookie + `X-Requested-With`) | `200` | `200` | PASS |
| `GET /api/auth/admin/me` after logout | `401` | `401` | PASS |

---

## 4. Actual Measured Load Test Results

### 4A. Voter Portal Access (`GET /login/voter`)

| Concurrency | OK / Total | Failed | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) | RSS After (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0 | 0.00% | 425.61 | 149.80 | 219.24 | 222.50 | 210.50 |
| 250 | 250 / 250 | 0 | 0.00% | 595.68 | 243.85 | 380.27 | 397.59 | 234.50 |
| 500 | 500 / 500 | 0 | 0.00% | 740.18 | 344.34 | 621.21 | 649.70 | 238.50 |
| 1,000 | 1,000 / 1,000 | 0 | 0.00% | 781.38 | 650.70 | 1,176.91 | 1,221.59 | 277.53 |
| 2,000 | 2,000 / 2,000 | 0 | 0.00% | 534.15 | 1,147.50 | 3,529.57 | 3,626.45 | 315.39 |
| 5,000 | 4,387 / 5,000 | 613 | 12.26% | 229.55 | 2,832.00 | 15,003.33 | 21,576.27 | 395.63 |
| 10,000 | 5,725 / 10,000 | 4,275 | 42.75% | 439.48 | 15,000.29 | 21,977.80 | 22,241.10 | 464.00 |

### 4B. Voter Authentication (`POST /api/auth/voter` — 5,000 synthetic voters)

| Concurrency | OK / Total | Failed | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Event Loop p99 (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0 | 0.00% | 1,107.82 | 86.20 | 87.39 | 87.44 | 77.73 |
| 250 | 250 / 250 | 0 | 0.00% | 1,236.26 | 192.53 | 195.38 | 195.71 | 170.79 |
| 500 | 500 / 500 | 0 | 0.00% | 1,135.40 | 413.27 | 427.07 | 428.04 | 366.22 |
| 1,000 | 1,000 / 1,000 | 0 | 0.00% | 1,062.77 | 881.52 | 886.10 | 886.99 | 776.47 |
| 2,000 | 2,000 / 2,000 | 0 | 0.00% | 557.54 | 981.13 | 3,488.45 | 3,493.43 | 23.12 |
| 5,000 | 4,239 / 5,000 | 761 | 15.22% | 226.82 | 2,856.59 | 21,546.51 | 21,901.82 | 14.19 |

### 4C. Ballot Loading (`GET /api/positions/active?voterId=...`)

**Isolation & Privacy Check:** PASS
- All 4 positions and candidates returned (`200 OK`)
- Voter 0 (already voted in President): `hasVoted: true`
- Voter 1 (has not voted): `hasVoted: false` (zero cross-voter leakage)
- Zero private voter fields (`secretCode`, `phone`, `name`) in cached response

| Concurrency | OK / Total | Failed | Error % | RPS | p50 (ms) | p95 (ms) | p99 (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 / 100 | 0 | 0.00% | 1,318.88 | 72.36 | 73.73 | 73.86 |
| 250 | 250 / 250 | 0 | 0.00% | 1,303.08 | 182.29 | 186.59 | 187.00 |
| 500 | 500 / 500 | 0 | 0.00% | 1,137.27 | 218.52 | 402.91 | 418.77 |
| 1,000 | 1,000 / 1,000 | 0 | 0.00% | 1,180.16 | 446.80 | 779.57 | 806.83 |
| 2,000 | 2,000 / 2,000 | 0 | 0.00% | 593.24 | 852.50 | 3,158.41 | 3,209.32 |
| 5,000 | 4,231 / 5,000 | 769 | 15.38% | 228.70 | 2,421.60 | 21,678.25 | 21,717.82 |

### 4D. Simultaneous Complete 4-Position Vote Submission (`POST /api/ballots/submit`)

| Concurrency | OK / Total | Vote Rows (Actual / Expected) | Ballots / min | p50 (ms) | p95 (ms) | p99 (ms) | DB Match | API Tally Match | Dup Reject | Idemp Replay | SMS Drain (ms) |
|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|---:|
| 10 | 10 / 10 | 40 / 40 | 28,275.21 | 20.56 | 20.64 | 20.64 | PASS | PASS | 409 | 200 | 0.06 |
| 25 | 25 / 25 | 100 / 100 | 30,248.03 | 48.20 | 48.52 | 48.54 | PASS | PASS | 409 | 200 | 0.02 |
| 50 | 50 / 50 | 200 / 200 | 27,188.69 | 107.99 | 108.83 | 108.91 | PASS | PASS | 409 | 200 | 0.02 |
| 100 | 100 / 100 | 400 / 400 | 22,460.97 | 257.92 | 258.84 | 262.74 | PASS | PASS | 409 | 200 | 0.02 |
| 200 | 200 / 200 | 800 / 800 | 14,526.26 | 817.06 | 822.03 | 822.36 | PASS | PASS | 409 | 200 | 0.02 |
| 500 | 500 / 500 | 2,000 / 2,000 | 6,700.53 | 2,135.24 | 4,099.95 | 4,393.67 | PASS | PASS | 409 | 200 | 0.02 |
| 1,000 | 1,000 / 1,000 | 4,000 / 4,000 | 3,378.20 | 5,551.66 | 15,909.60 | 17,298.91 | PASS | PASS | — | — | 0.07 |

*(0 HTTP 500, 0 HTTP 502/503, 0 timeouts, 0 lost votes, 0 duplicate votes, 0 partial ballots across all 1,885 ballots / 7,540 committed vote rows.)*

### Throughput & Latency Charts (Measured)

**Portal Access & Auth RPS by Concurrency**
```
  100 | Portal 426   Auth 1108  Ballot 1319
  250 | Portal 596   Auth 1236  Ballot 1303
  500 | Portal 740   Auth 1135  Ballot 1137
 1000 | Portal 781   Auth 1063  Ballot 1180   <-- Optimal read/auth knee
 2000 | Portal 534   Auth  558  Ballot  593   <-- Latency climbs >3s
 5000 | Portal 230   Auth  227  Ballot  229   <-- 12-15% timeouts
10000 | Portal 439*                           <-- 42.75% failures
```

**Vote Submission Throughput (Ballots / min)**
```
   10 | ████████████████████████████  28,275
   25 | ██████████████████████████████ 30,248
   50 | ███████████████████████████   27,189
  100 | ██████████████████████        22,461
  200 | ██████████████                14,526
  500 | ███████                        6,701
 1000 | ███                            3,378  (O(N^2) in-memory tx snapshot)
```

---

## 5. Advanced Stress, Spike, Endurance & Failure-Recovery Results

### 5A. Spike Test (`100 -> 500 -> 1000 -> 2000 -> 5000 -> 100 recovery`)
Mixed 20% portal HTML + 80% ballot loading:

| Step (Concurrency) | OK / Total | Error % | RPS | p50 (ms) | p95 (ms) | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|
| 100 (baseline) | 100 / 100 | 0.00% | 758.91 | 99.10 | 128.17 | 251.68 |
| 500 (spike 1) | 500 / 500 | 0.00% | 687.00 | 397.45 | 656.84 | 276.41 |
| 1,000 (spike 2) | 1,000 / 1,000 | 0.00% | 810.95 | 683.75 | 1,112.27 | 307.76 |
| 2,000 (spike 3) | 2,000 / 2,000 | 0.00% | 551.65 | 1,174.62 | 3,442.50 | 317.20 |
| 5,000 (peak spike) | 4,826 / 5,000 | 3.48% | 123.70 | 2,347.47 | 21,536.66 | 232.78 |
| 100 (recovery) | 100 / 100 | 0.00% | 585.99 | 105.01 | 156.95 | 242.14 |

**Result:** System recovered cleanly back to 0% errors and ~157ms p95 immediately after the 5,000-user spike.

### 5B. Burst Voting (500 Simultaneous Complete Ballots)
- **Accepted:** `500 / 500` (0 errors, 0 timeouts)
- **Committed DB rows:** `2,000 / 2,000` (exact match)
- **Elapsed:** `5.02 s` (`5,970.74 ballots/min`), p50 `1,796ms`, p95 `4,506ms`, p99 `4,878ms`
- **Event loop delay p99:** `33.82ms` | **SMS queue drain:** `0.10ms`

### 5C. Short Sustained Endurance Check (15s, 40 Concurrent Mixed VUs)
- **Total Requests:** `3,520` (`3,520 OK`, `0 failed`) — `234.67 RPS`
- **Ballots Committed:** `528` (`2,112 / 2,112` DB rows, exact match) — **`2,112 ballots/min` sustained**
- **Memory stability:** RSS moved from `269.72 MB` (5s) -> `271.35 MB` (10s), Heap `50.45 MB` -> `44.09 MB` (flat, no leak signal in 15s window)
- **Untested:** Full **15-minute, 30-minute, and 60-minute** endurance tests were **not executed** in this interactive session. Run `SCENARIO=endurance ENDURANCE_MINUTES=15|30|60 k6 run tests/load/securevote.k6.js` in staging.

### 5D. Failure & Recovery Testing (All Measured)

| Scenario | Observed Result | Status |
|---|---|---|
| Concurrent double-click (10 simultaneous submits, unique `submissionId`s) | `[201, 409×9]`, **4** DB rows committed | PASS |
| Concurrent idempotent retry (5 simultaneous submits, same `submissionId`) | `[201, 200×4]`, **4** DB rows committed | PASS |
| Simulated DB write failure + rollback + confirm + safe retry | Returned `503`, **0** partial rows, `/confirm`=`"not_recorded"`, retry=`201`, **4** rows, `/confirm`=`"recorded"` | PASS |
| Partial ballot submission (2 of 4 positions) | Rejected with `400`, **0** DB rows committed | PASS |
| Audit logging failure during ballot submit | Vote returned `201`, **4** DB rows committed safely | PASS |

---

## 6. Projected Capacity vs. Measured vs. Untested

| Category | Status | Details |
|---|---|---|
| Loopback Express + In-Memory Adapter (up to 10k portal, 5k auth/ballot, 1k vote submits) | **MEASURED** | Exact tables above |
| Single-instance MongoDB Atlas M10/M30 capacity | **PROJECTED (ESTIMATE)** | With `maxPoolSize: 50` and ~10–30ms RTT per transaction, single-instance vote writes typically peak around **150–400 ballots/sec (~9,000–24,000 ballots/min)** only if replica-set write contention stays low; requires staging k6 validation |
| 15 / 30 / 60-minute endurance tests | **UNTESTED** | Ready via `tests/load/securevote.k6.js` |
| Real Arkesel SMS provider latency under 1,000+ queued jobs | **UNTESTED** | Mocked/unconfigured in container (`not_configured`) |
| Multi-instance horizontal scaling / load balancer | **UNTESTED** | Requires Redis cache replacement for shared cache invalidation |

---

## 7. Identified Bottlenecks & Targeted Recommendations

1. **In-memory `$transaction` full-store snapshot (`backend/src/prisma.js`):** Deep-cloning the entire store on every write creates `O(N^2)` work during bursts (dropping throughput from `30k` to `3.4k` ballots/min at `c=1,000`). Only affects the in-memory preview adapter; real MongoDB uses native replica-set transactions. For better preview benchmarks, snapshot only touched collections/IDs.
2. **Linear scans in in-memory lookups (`secretCode`, `voterId`, `tokenHash`):** On the in-memory adapter, indexing by `id`/`secretCode`/`tokenHash` in a `Map` eliminates `O(N)` scans; MongoDB already defines unique indexes for these.
3. **Node.js `listen()` TCP backlog & single-process limit:** At `c=5,000–10,000`, a single Node.js event loop hits accept-queue saturation and timeouts (12–43% failure rate). Run behind a reverse proxy / load balancer with multiple Node workers (PM2 cluster or horizontal container replicas) and increase `backlog` (`app.listen(port, host, 4096)`).
4. **No application-level rate limiting:** Adding per-IP/per-code rate limiting (especially on `POST /api/auth/voter` and `POST /api/auth/admin`) will protect against brute-force and accidental retry storms during peak election traffic.
5. **Per-request `cors()` wrapper (`backend/src/server.js`):** Instantiate `cors(...)` once at module startup instead of creating a new middleware closure on every request.
6. **`morgan("dev")` stdout logging:** Enabled whenever `NODE_ENV !== "production"`; ensure `NODE_ENV=production` is set in production/staging so synchronous logging does not choke throughput.
7. **Full-collection scans in `GET /api/results` & `podiumService.js`:** Both load all voters and all vote rows to compute distinct voter sets. Under 10,000+ voters with multiple positions, replace with a MongoDB `$group` aggregation count or maintain a cached summary counter updated asynchronously.
8. **Voter authentication hardening (Risk note):** `POST /api/ballots/submit` and `GET /api/positions/active?voterId=...` currently trust `voterId` in the request rather than requiring a short-lived server-issued voter session token from `POST /api/auth/voter`. Consider issuing a signed/opaque voter session token without weakening usability.

---

## 8. Re-Running Against Staging (k6)

```bash
# 1. Portal access ramp
BASE_URL=https://staging.example.com SCENARIO=portal k6 run tests/load/securevote.k6.js

# 2. Realistic full voting flow (synthetic voters ONLY)
BASE_URL=https://staging.example.com SCENARIO=submit SYNTHETIC_CODES="SYNTH-00001,SYNTH-00002,..." k6 run tests/load/securevote.k6.js

# 3. Spike & endurance
BASE_URL=https://staging.example.com SCENARIO=spike k6 run tests/load/securevote.k6.js
BASE_URL=https://staging.example.com SCENARIO=endurance ENDURANCE_MINUTES=30 k6 run tests/load/securevote.k6.js
```
