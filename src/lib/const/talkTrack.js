export const TALK_TRACK = [
  {
    heading: "Instructions and Talk Track",
    content: [
      {
        heading: "Solution Overview",
        body: "Pharmaceutical logistics runs on strict temperature tolerances and tight replenishment windows. On July 13–15, 2026 across Meridian Pharma Distribution's US network—during a severe Midsouth and Plains summer heat wave—outbound shipments from Memphis Distribution Center (dc-mem) run into carrier delays: 2–8 °C Insulin glargine pens (insulin-glargine-100u) headed to Summit Health Pharmacy Denver (ph-denver) and a warehouse rebalance of Metformin HCl 500 mg (metformin-500mg) headed to Dallas Distribution Center (dc-dal), plus a cold-chain Adalimumab lane from Atlanta DC to Phoenix DC. Three specialized agents collaborate to uncover the root cause, validate alternative carriers by geography, and assess cold-chain route risk.",
      },
      {
        image: {
          src: "/img/benefits.png",
          alt: "Benefits",
        },
      },
      {
        heading: "How to Demo (Step-by-Step Walkthrough)",
        body: [
          "Disruption Analysis Tab: Click 'Start Simulation' to load the three delayed pharmaceutical shipments—PHM-2026-001 (2–8 °C insulin-glargine-100u, Memphis DC → Denver), PHM-2026-002 (metformin-500mg warehouse rebalance, Memphis DC → Dallas DC), and PHM-2026-003 (2–8 °C adalimumab-40mg, Atlanta DC → Phoenix DC).",
          "Root Cause Analysis Agent: Select a delayed shipment (start with PHM-2026-001) and click 'Analyze Selected Shipment'. The agent queries carrier history by core partnerId and runs Atlas Vector Search over pharmaceutical QA inspection reports to uncover systemic reefer compressor maintenance gaps at MedRoute Ground and generate a cGDP incident report.",
          "Inspect QA Evidence: Click 'View QA Reports' to show the exact retrieved QA inspection narratives and vector similarity scores, then click 'Find Alternative Routes' to move to Supply Chain Planning.",
          "Supply Chain Planning Tab: Click 'Find Alternative Routes'. The Transportation Planning Agent runs MongoDB $geoIntersects queries against carrier service polygons using core site coordinates, excludes the failed carrier, and compares validated alternatives—ColdLink Temperature Controlled (validated 2–8 °C ground) vs. Skyline Air Freight (expedited active thermal ULD air). (Tip: running PHM-2026-003 to Phoenix also shows $geoIntersects geographically excluding MedRoute Ground.)",
          "Risk Analysis Tab: Select an alternative carrier and click 'Analyze Risk'. Adjust weights for Carrier Reliability, Route Complexity, Weather Patterns, and Cold-Chain & Thermal Risk, then click 'Run Risk Analysis' to evaluate Value at Risk against active July heat-dome advisories and apply agent-recommended weights.",
        ],
      },
      {
        heading: "Standalone & Synthetic Data",
        body: [
          "Works completely standalone: every shipment, QA report, map route, and risk factor is self-explanatory with zero prerequisite steps from other demos and zero lot dependencies.",
          "Synthetic data only: all productIds, siteIds (dc-mem, dc-dal, ph-denver, dc-atl, dc-phx), and partnerIds (car-medroute-ground, car-coldlink, car-skyline-air) come from the shared core-v1 Meridian Pharma dataset.",
        ],
      },
    ],
  },
  {
    heading: "Supply Chain Handoff",
    content: [
      {
        heading: "When Presenting the Full Multi-Demo Suite",
        body: "Use this guide when presenting Logistics Disruption Management as Step 5 in the Meridian Pharma Distribution (dist-meridian) supply chain suite. The demo also works completely standalone.",
      },
      {
        heading: "Story Arc: Step 4 → Step 5 → Step 6",
        body: [
          "Step 4 — Labor Planning (Previous): During the July 13 afternoon shift (14:00–22:00) at Memphis Distribution Center (dc-mem), ambient crews stayed busy on elevated metformin-500mg rebalance volume while the supervisor rebalanced COLD_CHAIN-certified associates into Picking Zone B to recover the afternoon insulin-glargine-100u rush before evening carrier cutoff.",
          "Step 5 — Logistics Disruption Management (You Are Here): Memphis DC got the July 13 evening wave onto the dock on time—but once in transit on July 14 during the Midsouth & Plains summer heat dome, MedRoute Ground runs into a 2–8 °C reefer compressor fault on the Memphis → Denver insulin-glargine-100u lane and a mechanical breakdown on the Memphis → Dallas DC metformin-500mg warehouse rebalance lane. Three agents diagnose the carrier maintenance pattern via QA vector search, validate ColdLink Temperature Controlled vs. Skyline Air Freight via MongoDB geospatial queries, and quantify cold-chain route risk.",
          "Step 6 — Stockout Monitoring and Transfer Planning (Next): Even when carriers are rerouted quickly, transit delays and thermal holds ripple into downstream inventory positions. Step 6 monitors stockout anomalies across Meridian's distribution centers and coordinates inter-DC stock transfers before pharmacies and hospitals run short.",
        ],
      },
      {
        heading: "Live Transition Script",
        body: [
          "Bridge from Step 4: 'In Step 4, Memphis DC's floor crew recovered the July 13 afternoon cold-chain wave on insulin-glargine-100u and kept metformin-500mg warehouse rebalances moving so outbound shipments made carrier cutoff. Now it's the next morning—July 14—and those shipments have hit a 102 °F summer heat dome on the road. Let's see how multi-agent AI on MongoDB answers: who can still deliver on time?'",
          "Deliver the Payoff: Walk through PHM-2026-001 (Memphis DC → Denver, insulin-glargine-100u) from QA vector search root cause → geospatial coverage comparison (ColdLink 2–8 °C ground vs. Skyline expedited air) → Cold-Chain & Thermal Risk VaR analysis.",
          "Bridge to Step 6: 'Rerouting the delayed lane protects thermal stability and minimizes transit slippage, but delays and holds still create stock imbalances across regional hubs. Next in Step 6, let's see how autonomous stockout monitoring and transfer planning agents catch where Meridian will run short next.'",
        ],
      },
    ],
  },
  {
    heading: "Behind the Scenes",
    content: [
      {
        heading: "Architecture Overview",
        body: "The demo runs self-contained on its own MongoDB database (logistics_disruption_dev) plus a dedicated memory database (logistics_disruption_memory_dev) for per-agent LangGraph checkpoints. At seed time it reads shared pharmaceutical master data (product, site, partner—never lot) read-only from scm_core_dev with automatic fallback to a committed core-v1 snapshot. Three agents—Root Cause Analysis, Transportation Planning, and Risk Analysis—are orchestrated with LangGraph and powered by Amazon Bedrock and Voyage AI embeddings.",
      },
      {
        image: {
          src: "/img/architecture_diagram.png",
          alt: "Architecture Overview",
        },
      },
      {
        heading: "Key Details",
        body: [
          "Hybrid Shared Core (Read-Only + Pinned Fallback): Core productId, siteId (with GeoJSON coordinates), and partnerId records are validated against a demo needs list before seeding, and every seeded document is stamped with core_version and core_source (live or pinned). A _seed_meta marker prevents restarts from reseeding.",
          "Atlas Vector Search: Voyage AI (voyage-3) embeddings on pharmaceutical QA inspection reports let the Root Cause Analysis Agent surface recurring reefer maintenance, summer thermal telemetry, and cGDP compliance patterns.",
          "MongoDB 2dsphere Geospatial Queries: $geoIntersects and $geoNear match core site GeoJSON points against carrier service polygons to validate geographic coverage and calculate corridor cost, transit time, and CO2 emissions.",
          "Risk Analysis: Combines active US summer weather events, cold-chain thermal/cGDP incidents, and carrier shipment performance by core carrierId to compute Value at Risk and suggest risk weight adjustments.",
          "Isolated Per-Agent Memory: MongoDBSaver persists thread checkpoints into dedicated per-agent collections (rca_checkpoints, transportation_checkpoints, risk_checkpoints) in logistics_disruption_memory_dev.",
        ],
      },
    ],
  },
  {
    heading: "Why MongoDB?",
    content: [
      {
        heading: "AI-powered pharmaceutical supply chains are built on MongoDB",
        body: " ",
      },
      {
        image: {
          src: "/img/why-mongodb.svg",
          alt: "Why MongoDB",
        },
      },
      {
        heading: "A unified data foundation for agentic AI",
        body: "MongoDB Atlas unifies structured operational logistics records, GeoJSON site coordinates and carrier service polygons, unstructured QA inspection reports with Atlas Vector Search, and persistent per-agent LangGraph memory in a single platform.",
      },
      {
        heading: "Built for regulated cold-chain resilience",
        body: "Pharmaceutical distributors need fast, auditable rerouting decisions when temperature-controlled lanes face disruptions. MongoDB's flexible document model stores evolving thermal telemetry, cGDP compliance metadata, and core provenance fields without rigid schema migrations.",
      },
      {
        image: {
          src: "/img/ai-illustration-spot.png",
          alt: "AI Illustration",
        },
      },
    ],
  },
];
