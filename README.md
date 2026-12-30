# Pharmaceutical Logistics Disruption Management (Multi-Agent Supply Chain)

This demo walks users through handling a delayed pharmaceutical shipment on a temperature-controlled US domestic lane for **Meridian Pharma Distribution**, running self-contained on its own MongoDB database seeded from the shared pharmaceutical master data (`product`, `site`, `partner` — no dependency on `lot`).

1. **Disruption Analysis (Root Cause Analysis Agent)**: Investigates delayed July 13–15, 2026 shipments (including 2–8 °C `insulin-glargine-100u` pens from Memphis DC to Denver, a `metformin-500mg` warehouse rebalance from Memphis DC to Dallas DC, and 2–8 °C `adalimumab-40mg` from Atlanta DC to Phoenix DC) using carrier history keyed by core `partnerId` and Atlas Vector Search over pharmaceutical QA inspection reports to generate a cGDP incident report.
2. **Supply Chain Planning (Transportation Planning Agent)**: Runs MongoDB `$geoIntersects` and `$geoNear` geospatial queries against carrier service polygons and core site GeoJSON coordinates to exclude the failed carrier, filter by geographic coverage, and compare validated alternatives (`car-coldlink` vs. `car-skyline-air`).
3. **Risk Analysis (Risk Analysis Agent)**: Combines US domestic weather events, cold-chain thermal/cGDP compliance incidents, and carrier shipment performance to compute Value at Risk and recommend adjustments across Carrier Reliability, Route Complexity, Weather Patterns, and Cold-Chain & Thermal Risk.

## Shared Master Data Pattern (`core-v1`)

- **Read-only core**: At seed time, `scripts/seed.mjs` reads `product`, `site`, and `partner` read-only from `CORE_DB_NAME` (default `scm_core_dev`). Lots are never read, and nothing joins across databases at runtime.
- **Demo needs check & pinned fallback**: Required IDs are declared in `src/lib/core/needs.js`. If `scm_core_dev` is unreachable or lacks required records, seeding automatically falls back to the pinned `core-v1` snapshot in `data/core-snapshot/` and logs the fallback.
- **Provenance**: Every seeded document carries `core_version` (`"core-v1"`) and `core_source` (`"live"` or `"pinned"`).
- **Seed guard & database isolation**:
  - Demo data lives in `DATABASE_NAME` (default `logistics_disruption_dev`). The seed script refuses to write to protected databases (`scm_core_dev`, `multiagent-logistics`) or the memory database.
  - A marker document (`_seed_meta/pharma-core-seed`) prevents restarts from reseeding unless `--force` is passed.
  - LangGraph agent checkpoints live in a dedicated `MEMORY_DATABASE_NAME` (default `logistics_disruption_memory_dev`) with per-agent checkpoint collections (`rca_checkpoints`, `transportation_checkpoints`, `risk_checkpoints`).

## Getting Started

### Prerequisites

- Node.js 18+
- MongoDB Atlas (with Atlas Vector Search enabled for `shipment_qa_reports`)
- AWS Account with Amazon Bedrock access and AWS CLI configured locally
- Voyage AI API key (`voyage-3`, 1024 dimensions)

### Setup

1. **Configure AWS credentials for Bedrock access:**

   ```bash
   aws configure sso
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Set up environment variables:**

   ```bash
   cp .env.example .env
   ```

   Set your credentials and database names in `.env`:

   ```env
   MONGODB_URI="<your-mongodb-uri>"
   DATABASE_NAME="logistics_disruption_dev"
   MEMORY_DATABASE_NAME="logistics_disruption_memory_dev"
   CORE_DB_NAME="scm_core_dev"
   AWS_REGION="us-east-1"
   AWS_PROFILE="default"
   COMPLETION_MODEL="us.anthropic.claude-haiku-4-5-20251001-v1:0"
   VOYAGE_API_KEY="<your-voyage-api-key>"
   EMBEDDING_MODEL="voyage-3"
   ```

4. **Validate and seed the demo database:**

   Dry-run core needs check (writes nothing):

   ```bash
   node scripts/seed.mjs --check
   ```

   Seed `logistics_disruption_dev` (reads `scm_core_dev` live, falls back to `data/core-snapshot/` if unavailable, creates `2dsphere` and query indexes, and records `_seed_meta`):

   ```bash
   npm run seed
   ```

   Useful flags:
   - `node scripts/seed.mjs --force` — drop and reseed owned demo collections
   - `node scripts/seed.mjs --pinned` — force seeding from the pinned `core-v1` snapshot

5. **Generate QA report embeddings and Atlas Vector Search index:**

   ```bash
   npm run embed
   ```

6. **Start the application:**

   ```bash
   npm run dev
   ```

   Or with Docker:

   ```bash
   docker-compose up
   ```

Open [http://localhost:8080](http://localhost:8080) in your browser to explore the demo.

