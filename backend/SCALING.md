# Running SecureVote at Scale (10,000+ Voters & High Concurrency)

SecureVote is optimized to serve 10,000+ voters smoothly without full-collection scans, oversized DOM trees, or cold-start index storms.

## Recommended Production Architecture

For reliable background imports, SMS scheduling, live broadcast polling, and low database latency, host the Express API and background workers on a **persistent Node.js service in the same cloud region as MongoDB Atlas** (see `Dockerfile` and `render.yaml`).

- **Persistent Node Service** — Runs `node backend/src/server.js` continuously so background voter import batches (500 rows/batch), SMS queues, and election auto-close timers execute reliably without serverless execution timeouts.
- **Shared Redis Cache (`REDIS_URL`)** — Caches dashboard summaries, podium tallies, confidential participation KPIs, and SMS audience counts across all API instances with non-blocking `SCAN`-based invalidation. If `REDIS_URL` is unset or temporarily unreachable, SecureVote automatically falls back to a bounded in-memory cache with a 30s circuit-breaker cooldown.
- **Same-Region Deployment** — Place the API server, Redis cache, and MongoDB Atlas cluster in the same cloud region (e.g. `eu-central-1` / Frankfurt or `us-east-1` / Virginia) so round-trip latency stays around 1–5 ms instead of 80–250 ms.
- **Frontend Compatibility** — You can either serve the built SPA directly from the same container (`frontend/dist`) or keep hosting the frontend on Vercel (`frontend/vercel.json`) with `VITE_API_BASE_URL` pointing to the persistent backend. Existing Vercel serverless configs (`vercel.json`, `api/index.js`) remain intact as a fallback.

## Database Maintenance & Connection Pooling

- **Deploy-Time Index Creation** — Run `npm run db:indexes` once during release/deploy (configured via `preDeployCommand` in `render.yaml`). On serverless cold starts (`VERCEL=1`), automatic index creation is skipped unless `AUTO_CREATE_INDEXES=true`.
- **Pool Tuning** — Defaults are tuned automatically (`maxPoolSize: 8, minPoolSize: 1` on Vercel serverless; `maxPoolSize: 25, minPoolSize: 2` on persistent servers) and can be overridden with `MONGO_MAX_POOL_SIZE` and `MONGO_MIN_POOL_SIZE`.
- **Aggregated Queries** — Dashboards, podium results, SMS audience totals, and participation counts use indexed `count()` calls and disk-backed MongoDB `$group` aggregations rather than loading all voter or vote documents into memory.
- **Server-Side Pagination** — Voter Management, Confidential Broadcast Participation, SMS Recipient Picker, and Printable Voter Cards all request paginated slices from the API so browsers never render thousands of rows at once.

## Required Production Environment Variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` (or `MONGODB_URI`) | Pooled MongoDB Atlas connection string |
| `SESSION_SECRET` | Strong random secret for signing auth sessions |
| `REDIS_URL` | Optional shared Redis URL for multi-instance caching |
| `MONGO_MAX_POOL_SIZE` / `MONGO_MIN_POOL_SIZE` | Optional connection pool overrides |
| `AUTO_CREATE_INDEXES` | Set `false` in production when running `npm run db:indexes` during deploy |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins allowed by CORS |

## Horizontal Scale & Load Testing

1. Run multiple stateless `server.js` instances behind a load balancer once `REDIS_URL` is configured.
2. Size your MongoDB Atlas tier appropriately for election-day write bursts.
3. Keep `NODE_ENV=production` so verbose request logging (`morgan`) stays disabled.
4. Load test `/api/health`, `/api/results/podium`, `/api/broadcast/participation`, and scripted `POST /api/votes` with [k6](https://k6.io/) or `autocannon` before live elections.
