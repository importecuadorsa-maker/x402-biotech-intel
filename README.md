# x402 Biotech Intel

Public federal biomedical and regulatory intelligence (**ClinicalTrials.gov v2**, **OpenFDA**, **NCBI PubMed**) exposed as a **Paid Remote MCP Server** and REST API with native **x402 v2 Base Mainnet USDC** settlement.

- **Remote MCP Endpoint**: `https://x402-biotech-intel.xiaolin-tools.workers.dev/mcp`
- **Network**: Base Mainnet (`eip155:8453`) · **Asset**: Native USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Receiver**: `0x2433dAA9832b62AA506C3691EE40141b549a2f96`

## Endpoints & Tools

| Tool / Route | Price (USDC) | Purpose |
| :--- | :---: | :--- |
| `search_pubmed_count` (`GET /v1/biotech/pubmed-search`) | **Free** | PubMed hit count and latest PMID list |
| `get_clinical_trial_status` (`GET /v1/biotech/trial-status`) | **$0.025** | ClinicalTrials.gov v2 phase, status & completion catalyst dates |
| `get_fda_safety_and_recalls` (`GET /v1/biotech/fda-safety`) | **$0.040** | OpenFDA boxed warning, recall actions & top FAERS reactions |
| `get_biotech_catalyst_brief` (`GET /v1/biotech/catalyst-brief`) | **$0.080** | Combined ClinicalTrials + OpenFDA + PubMed diligence brief |

> Objective extraction of public US federal regulatory archives only; does not constitute medical or investment advice. Zero PHI accessed.
