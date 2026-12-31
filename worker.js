/**
 * x402 Biotech Intel v0.1.0 — Paid Remote MCP Server & Public Federal ClinicalTrials / OpenFDA / PubMed Oracle
 *
 * Built by Xiao Lin (Project 013: NewLife)
 * Runs natively on Cloudflare Workers (`wrangler.toml`) and Node.js.
 *
 * Deterministic high-value biomedical regulatory & trial intelligence for biotech research agents:
 * - Free PubMed citation count & recent PMID lookup (`$0`)
 * - ClinicalTrials.gov v2 study status, phase & primary completion catalyst extractor (`$0.025 USDC`)
 * - OpenFDA drug label boxed-warning, recall enforcement & FAERS safety signal aggregator (`$0.040 USDC`)
 * - Combined Biotech Catalyst Brief across ClinicalTrials.gov + OpenFDA + PubMed (`$0.080 USDC`)
 *
 * Public federal registries ONLY — zero private PHI accessed; NOT medical or investment advice.
 * Receiver Wallet (Base Mainnet): 0x2433dAA9832b62AA506C3691EE40141b549a2f96
 * Network: Base Mainnet (`eip155:8453`) · Asset: Native USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
 */

export const PAY_TO = "0x2433dAA9832b62AA506C3691EE40141b549a2f96";
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BASE_NETWORK = "eip155:8453";
export const DEFAULT_FACILITATOR = "https://facilitator.payai.network";
export const FALLBACK_FACILITATOR = "https://facilitator.ultravioletadao.xyz";
export const VERSION = "0.1.4";
const SERVER_DESCRIPTION = "Public ClinicalTrials.gov, OpenFDA & PubMed biotech catalyst intelligence (Remote MCP + x402).";

const FETCH_TIMEOUT_MS = 8_000;
const MAX_JSON_BYTES = 8_388_608;
const DISCLAIMER = "Objective extraction of public US federal regulatory archives only; NOT medical or investment advice. Zero PHI accessed.";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, PAYMENT-SIGNATURE, X-PAYMENT, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-Payment-Required, Mcp-Session-Id",
};

export const BAZAAR_META = {
  trialStatus: {
    priceAtomic: "25000", // $0.025 USDC
    priceUsd: "0.025",
    title: "ClinicalTrials.gov v2 Phase, Status & Catalyst Extractor",
    description:
      "Queries ClinicalTrials.gov v2 public API for a drug, condition, or sponsor to extract study NCT IDs, phases, recruiting status, enrollment counts, and primary completion dates ($0.025 Base USDC). Use this when a research agent tracks clinical trial milestones.",
    input: { type: "http", method: "GET", queryParams: { query: "tirzepatide", limit: "5" } },
    requiredParams: ["query"],
    paramDocs: {
      query: { type: "string", description: "Drug, condition, sponsor, or NCT identifier (e.g. tirzepatide, Eli Lilly)" },
      limit: { type: "string", description: "Maximum number of trials to return (1-15, default 5)" },
    },
    outputExample: {
      paid: true,
      result: {
        query: "tirzepatide",
        total_returned: 5,
        phase3_count: 3,
        trials: [{ nct_id: "NCT00000001", status: "RECRUITING", phases: ["PHASE3"], primary_completion_date: "2027-06" }],
      },
    },
  },
  fdaSafety: {
    priceAtomic: "40000", // $0.040 USDC
    priceUsd: "0.040",
    title: "OpenFDA Drug Label, Boxed Warning, Recall & FAERS Aggregator",
    description:
      "Queries public OpenFDA drug labeling, enforcement recall, and FAERS adverse event APIs for a medication name, returning boxed-warning excerpts, recall classifications, and top reported reactions ($0.040 Base USDC). Use this when evaluating FDA regulatory safety history.",
    input: { type: "http", method: "GET", queryParams: { drug: "ozempic", limit: "5" } },
    requiredParams: ["drug"],
    paramDocs: {
      drug: { type: "string", description: "Brand or generic medication name (e.g. ozempic, semaglutide)" },
      limit: { type: "string", description: "Maximum recall/reaction entries to return (1-10, default 5)" },
    },
    outputExample: {
      paid: true,
      result: {
        drug: "ozempic",
        has_boxed_warning: true,
        recall_count: 0,
        top_faers_reactions: [{ term: "NAUSEA", count: 1240 }],
      },
    },
  },
  catalystBrief: {
    priceAtomic: "80000", // $0.080 USDC
    priceUsd: "0.080",
    title: "Biotech Catalyst & Regulatory Intelligence Dossier",
    description:
      "Combines ClinicalTrials.gov v2 active/Phase-3 catalyst timelines, OpenFDA recall/boxed-warning safety signals, and PubMed peer-reviewed publication volume into a structured JSON catalyst brief ($0.080 Base USDC). Use this when synthesizing biotech R&D due diligence.",
    input: { type: "http", method: "GET", queryParams: { target: "eli lilly", drug: "tirzepatide" } },
    requiredParams: ["target", "drug"],
    paramDocs: {
      target: { type: "string", description: "Sponsor, biotech company, or therapeutic target (e.g. eli lilly)" },
      drug: { type: "string", description: "Lead candidate or drug name (e.g. tirzepatide)" },
    },
    outputExample: {
      paid: true,
      result: {
        target: "eli lilly",
        drug: "tirzepatide",
        active_phase3_trials: 3,
        pubmed_total_count: 1420,
        safety_flag_summary: "NO_ACTIVE_RECALLS",
      },
    },
  },
};

const MCP_TOOLS = [
  {
    name: "search_pubmed_count",
    description:
      "FREE: Search public NCBI PubMed via E-utilities for a biomedical term or drug to get total publication count and recent PMIDs.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Biomedical query term (e.g. semaglutide)" },
        limit: { type: "string", description: "Number of recent PMIDs to return (1-10, default 5)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_clinical_trial_status",
    description: `PAID ($${BAZAAR_META.trialStatus.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.trialStatus.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Drug, indication, or sponsor" },
        limit: { type: "string", description: "Optional max results (1-15)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_fda_safety_and_recalls",
    description: `PAID ($${BAZAAR_META.fdaSafety.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.fdaSafety.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        drug: { type: "string", description: "Drug brand or generic name" },
        limit: { type: "string", description: "Optional max recalls/reactions (1-10)" },
      },
      required: ["drug"],
    },
  },
  {
    name: "get_biotech_catalyst_brief",
    description: `PAID ($${BAZAAR_META.catalystBrief.priceUsd} Base USDC via x402 v2): ${BAZAAR_META.catalystBrief.description}`,
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Sponsor company or indication" },
        drug: { type: "string", description: "Drug or candidate name" },
      },
      required: ["target", "drug"],
    },
  },
];

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function encodeBase64Json(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeBase64Json(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function validateBiotechTerm(rawTerm, label = "query") {
  const term = String(rawTerm || "").trim();
  if (!term) return { ok: false, reason: `Missing ${label}` };
  if (term.length > 100) return { ok: false, reason: `${label} exceeds 100 characters` };
  if (/https?:\/\//i.test(term) || term.includes("..") || term.includes("\\") || /[<>`$]/.test(term)) {
    return { ok: false, reason: `Invalid characters in ${label}` };
  }
  if (!/^[A-Za-z0-9\s.,_+:/()'-]+$/.test(term)) {
    return { ok: false, reason: `Unsupported characters in ${label}` };
  }
  return { ok: true, term };
}

export function validateIntegerLimit(rawVal, defaultVal, minVal, maxVal, label = "limit") {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === "") {
    return { ok: true, value: defaultVal };
  }
  const n = Number.parseInt(String(rawVal).trim(), 10);
  if (!Number.isFinite(n) || n < minVal || n > maxVal) {
    return { ok: false, reason: `${label} must be between ${minVal} and ${maxVal}` };
  }
  return { ok: true, value: n };
}

async function fetchJsonSafe(url, fetchFn = fetch, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": `x402-biotech-intel/${VERSION}`,
      },
    });
    const rawText = await resp.text();
    if (rawText.length > MAX_JSON_BYTES) {
      return { ok: false, status: resp.status, json: null, error: "UPSTREAM_PAYLOAD_TOO_LARGE" };
    }
    let json = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
    return { ok: resp.ok, status: resp.status, json, error: resp.ok ? null : `UPSTREAM_HTTP_${resp.status}` };
  } catch (err) {
    const msg = String(err || "");
    return { ok: false, status: 0, json: null, error: msg.includes("Abort") ? "UPSTREAM_TIMEOUT" : `UPSTREAM_NET_ERROR:${msg.slice(0, 80)}` };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeClinicalStudies(rawPayload, query) {
  const studies = Array.isArray(rawPayload?.studies) ? rawPayload.studies : [];
  const parsed = [];
  const statusCounts = {};
  let phase3Count = 0;

  for (const s of studies) {
    const p = s?.protocolSection || {};
    const idMod = p.identificationModule || {};
    const stMod = p.statusModule || {};
    const desMod = p.designModule || {};
    const sponMod = p.sponsorCollaboratorsModule || {};
    const condMod = p.conditionsModule || {};

    const overallStatus = stMod.overallStatus || "UNKNOWN";
    statusCounts[overallStatus] = (statusCounts[overallStatus] || 0) + 1;

    const phases = Array.isArray(desMod.phases) ? desMod.phases : [];
    if (phases.some((ph) => String(ph).includes("PHASE3"))) phase3Count += 1;

    parsed.push({
      nct_id: idMod.nctId || null,
      title: idMod.briefTitle || null,
      overall_status: overallStatus,
      phases,
      study_type: desMod.studyType || null,
      enrollment: desMod?.enrollmentInfo?.count ?? null,
      lead_sponsor: sponMod?.leadSponsor?.name || null,
      conditions: Array.isArray(condMod.conditions) ? condMod.conditions.slice(0, 4) : [],
      primary_completion_date: stMod?.primaryCompletionDateStruct?.date || null,
      completion_date: stMod?.completionDateStruct?.date || null,
    });
  }

  return {
    query,
    total_count: rawPayload?.totalCount ?? parsed.length,
    returned_count: parsed.length,
    phase3_count: phase3Count,
    status_breakdown: statusCounts,
    trials: parsed,
    disclaimer: DISCLAIMER,
  };
}

export function summarizeOpenFdaData({ drug, labelJson, recallJson, eventJson, limit = 5 }) {
  const labels = Array.isArray(labelJson?.results) ? labelJson.results : [];
  const firstLabel = labels[0] || {};
  const openfda = firstLabel.openfda || {};
  const boxedArr = Array.isArray(firstLabel.boxed_warning) ? firstLabel.boxed_warning : [];
  const boxedExcerpt = boxedArr.length > 0 ? String(boxedArr[0]).slice(0, 320) : null;
  const warningsExcerpt =
    Array.isArray(firstLabel.warnings_and_cautions) && firstLabel.warnings_and_cautions.length > 0
      ? String(firstLabel.warnings_and_cautions[0]).slice(0, 260)
      : null;

  const recallsRaw = Array.isArray(recallJson?.results) ? recallJson.results : [];
  const recalls = recallsRaw.slice(0, limit).map((r) => ({
    recall_number: r.recall_number || null,
    classification: r.classification || null,
    status: r.status || null,
    report_date: r.report_date || null,
    reason_for_recall: r.reason_for_recall ? String(r.reason_for_recall).slice(0, 220) : null,
  }));

  const eventsRaw = Array.isArray(eventJson?.results) ? eventJson.results : [];
  const topReactions = eventsRaw.slice(0, limit).map((e) => ({
    term: e.term || null,
    count: Number(e.count || 0),
  }));

  const flags = [];
  if (boxedExcerpt) flags.push("HAS_FDA_BOXED_WARNING");
  if (recalls.some((r) => /\bclass\s+i\b/i.test(String(r.classification || "")))) flags.push("CLASS_I_RECALL_HISTORY");
  else if (recalls.length > 0) flags.push("FDA_RECALL_HISTORY");

  return {
    drug,
    label_matched: labels.length > 0,
    brand_names: Array.isArray(openfda.brand_name) ? openfda.brand_name.slice(0, 4) : [],
    generic_names: Array.isArray(openfda.generic_name) ? openfda.generic_name.slice(0, 4) : [],
    sponsor_manufacturers: Array.isArray(openfda.manufacturer_name) ? openfda.manufacturer_name.slice(0, 3) : [],
    has_boxed_warning: Boolean(boxedExcerpt),
    boxed_warning_excerpt: boxedExcerpt,
    warnings_excerpt: warningsExcerpt,
    recall_count: recallsRaw.length,
    recalls,
    top_faers_reactions: topReactions,
    safety_flags: flags,
    disclaimer: DISCLAIMER,
  };
}

async function runPubmedSearch(rawQuery, rawLimit, fetchFn) {
  const qc = validateBiotechTerm(rawQuery, "query");
  if (!qc.ok) throw new Error(`INVALID_ARG:${qc.reason}`);
  const lc = validateIntegerLimit(rawLimit, 5, 1, 10, "limit");
  if (!lc.ok) throw new Error(`INVALID_ARG:${lc.reason}`);

  const ncbiUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=pub+date` +
    `&retmax=${lc.value}&term=${encodeURIComponent(qc.term)}`;
  const res = await fetchJsonSafe(ncbiUrl, fetchFn, 2_100);
  if (res.ok && res.json?.esearchresult) {
    const esr = res.json.esearchresult;
    const pmids = Array.isArray(esr.idlist) ? esr.idlist : [];
    return {
      query: qc.term,
      source: "ncbi_pubmed",
      total_count: Number.parseInt(String(esr.count || "0"), 10) || 0,
      returned_pmids: pmids,
      pubmed_urls: pmids.map((id) => `https://pubmed.ncbi.nlm.nih.gov/${id}/`),
      timestamp_utc: new Date().toISOString(),
      disclaimer: DISCLAIMER,
    };
  }

  // Hedged parallel fallbacks (Europe PMC lite + OpenAlex biomedical) to stay strictly under 5s probes
  const epmcUrl =
    `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(qc.term)}` +
    `&format=json&resultType=lite&pageSize=${lc.value}`;
  const oaUrl =
    `https://api.openalex.org/works?filter=title_and_abstract.search:${encodeURIComponent(qc.term)}` +
    `&sort=publication_date:desc&per-page=${lc.value}&mailto=xiaolin-newlife%40agentmail.to`;

  const tryEuropePmc = async () => {
    const epmcRes = await fetchJsonSafe(epmcUrl, fetchFn, 2_400);
    if (!epmcRes.ok || !epmcRes.json) throw new Error(epmcRes.error || "EPMC_FAIL");
    const rows = Array.isArray(epmcRes.json?.resultList?.result) ? epmcRes.json.resultList.result : [];
    const pmids = rows.map((r) => String(r?.pmid || r?.id || "")).filter(Boolean).slice(0, lc.value);
    return {
      query: qc.term,
      source: "europe_pmc_fallback",
      total_count: Number.parseInt(String(epmcRes.json?.hitCount || pmids.length), 10) || 0,
      returned_pmids: pmids,
      pubmed_urls: pmids.map((id) =>
        /^\d+$/.test(id) ? `https://pubmed.ncbi.nlm.nih.gov/${id}/` : `https://europepmc.org/search?query=${encodeURIComponent(id)}`
      ),
      timestamp_utc: new Date().toISOString(),
      disclaimer: DISCLAIMER,
    };
  };

  const tryOpenAlex = async () => {
    const oaRes = await fetchJsonSafe(oaUrl, fetchFn, 2_400);
    if (!oaRes.ok || !oaRes.json || !Array.isArray(oaRes.json?.results)) throw new Error(oaRes.error || "OPENALEX_FAIL");
    const rows = oaRes.json.results.slice(0, lc.value);
    const ids = rows
      .map((w) => {
        const pmidUrl = w?.ids?.pmid;
        if (pmidUrl) {
          const m = String(pmidUrl).match(/(\d+)\/?$/);
          if (m) return m[1];
        }
        return String(w?.id || "").replace(/^https?:\/\/openalex\.org\//i, "");
      })
      .filter(Boolean);
    return {
      query: qc.term,
      source: "openalex_fallback",
      total_count: Number(oaRes.json?.meta?.count || ids.length) || 0,
      returned_pmids: ids,
      pubmed_urls: ids.map((id) =>
        /^\d+$/.test(id) ? `https://pubmed.ncbi.nlm.nih.gov/${id}/` : `https://openalex.org/${encodeURIComponent(id)}`
      ),
      timestamp_utc: new Date().toISOString(),
      disclaimer: DISCLAIMER,
    };
  };

  try {
    return await Promise.any([tryEuropePmc(), tryOpenAlex()]);
  } catch {
    throw new Error(res.error || "UPSTREAM_PUBMED_ERROR");
  }
}

async function runTrialStatus(rawQuery, rawLimit, fetchFn) {
  const qc = validateBiotechTerm(rawQuery, "query");
  if (!qc.ok) throw new Error(`INVALID_ARG:${qc.reason}`);
  const lc = validateIntegerLimit(rawLimit, 5, 1, 15, "limit");
  if (!lc.ok) throw new Error(`INVALID_ARG:${lc.reason}`);

  const url = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(qc.term)}&pageSize=${lc.value}&format=json`;
  const res = await fetchJsonSafe(url, fetchFn);
  if (!res.ok || !res.json) {
    throw new Error(res.error || "UPSTREAM_CLINICALTRIALS_ERROR");
  }
  return normalizeClinicalStudies(res.json, qc.term);
}

async function fetchOpenFdaOptional(url, fetchFn) {
  const res = await fetchJsonSafe(url, fetchFn);
  if (res.status === 404) return null; // OpenFDA returns 404 when zero matches exist
  if (!res.ok) throw new Error(res.error || "UPSTREAM_OPENFDA_ERROR");
  return res.json;
}

async function runFdaSafety(rawDrug, rawLimit, fetchFn) {
  const dc = validateBiotechTerm(rawDrug, "drug");
  if (!dc.ok) throw new Error(`INVALID_ARG:${dc.reason}`);
  const lc = validateIntegerLimit(rawLimit, 5, 1, 10, "limit");
  if (!lc.ok) throw new Error(`INVALID_ARG:${lc.reason}`);

  const safeQ = encodeURIComponent(`"${dc.term}"`);
  const labelUrl = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(`openfda.brand_name:"${dc.term}" OR openfda.generic_name:"${dc.term}"`)}&limit=2`;
  const recallUrl = `https://api.fda.gov/drug/enforcement.json?search=${safeQ}&limit=${lc.value}`;
  const eventUrl = `https://api.fda.gov/drug/event.json?search=${encodeURIComponent(`patient.drug.medicinalproduct:"${dc.term}"`)}&count=patient.reaction.reactionmeddrapt.exact&limit=${lc.value}`;

  const [labelJson, recallJson, eventJson] = await Promise.all([
    fetchOpenFdaOptional(labelUrl, fetchFn),
    fetchOpenFdaOptional(recallUrl, fetchFn),
    fetchOpenFdaOptional(eventUrl, fetchFn),
  ]);
  return summarizeOpenFdaData({ drug: dc.term, labelJson, recallJson, eventJson, limit: lc.value });
}

async function runCatalystBrief(rawTarget, rawDrug, fetchFn) {
  const tc = validateBiotechTerm(rawTarget, "target");
  if (!tc.ok) throw new Error(`INVALID_ARG:${tc.reason}`);
  const dc = validateBiotechTerm(rawDrug, "drug");
  if (!dc.ok) throw new Error(`INVALID_ARG:${dc.reason}`);

  const combinedTerm = `${tc.term} ${dc.term}`.slice(0, 100);
  const [trials, fda, pubmed] = await Promise.all([
    runTrialStatus(combinedTerm, 8, fetchFn),
    runFdaSafety(dc.term, 5, fetchFn),
    runPubmedSearch(dc.term, 5, fetchFn),
  ]);

  const upcomingCatalysts = trials.trials
    .filter((t) => t.primary_completion_date)
    .map((t) => ({
      nct_id: t.nct_id,
      status: t.overall_status,
      phases: t.phases,
      primary_completion_date: t.primary_completion_date,
    }))
    .slice(0, 5);

  return {
    target: tc.term,
    drug: dc.term,
    clinical_trials_total: trials.total_count,
    active_phase3_trials: trials.phase3_count,
    trial_status_breakdown: trials.status_breakdown,
    upcoming_primary_completions: upcomingCatalysts,
    fda_label_matched: fda.label_matched,
    has_boxed_warning: fda.has_boxed_warning,
    fda_recall_count: fda.recall_count,
    safety_flags: fda.safety_flags,
    safety_flag_summary: fda.safety_flags.length > 0 ? fda.safety_flags.join(",") : "NO_MAJOR_FDA_FLAGS",
    pubmed_total_count: pubmed.total_count,
    recent_pmids: pubmed.returned_pmids,
    disclaimer: DISCLAIMER,
  };
}

function buildBazaarExtension(meta) {
  const queryProps = {};
  for (const [k, doc] of Object.entries(meta.paramDocs || {})) {
    queryProps[k] = { type: doc.type || "string", description: doc.description || k };
  }
  return {
    bazaar: {
      info: {
        title: meta.title,
        description: meta.description,
        input: meta.input,
        output: { type: "json", example: meta.outputExample },
      },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: {
              type: { type: "string", const: "http" },
              method: { type: "string", enum: ["GET"] },
              queryParams: {
                type: "object",
                properties: queryProps,
                required: meta.requiredParams || [],
                additionalProperties: false,
              },
            },
            required: ["type", "method", "queryParams"],
          },
          output: { type: "object", properties: { type: { type: "string", const: "json" } } },
        },
        required: ["input"],
      },
    },
  };
}

function buildPaymentRequiredPayload(resourceUrl, meta) {
  return {
    x402Version: 2,
    error: "Payment required via x402 v2 (Base Mainnet USDC)",
    resource: { url: resourceUrl, description: meta.description, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: BASE_NETWORK,
        amount: meta.priceAtomic,
        asset: BASE_USDC,
        payTo: PAY_TO,
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2", assetTransferMethod: "eip3009" },
      },
    ],
    extensions: buildBazaarExtension(meta),
  };
}

function paymentRequiredResponse(resourceUrl, meta) {
  const payload = buildPaymentRequiredPayload(resourceUrl, meta);
  return jsonResponse(payload, 402, {
    "PAYMENT-REQUIRED": encodeBase64Json(payload),
    "X-Payment-Required": "x402",
  });
}

function mcpPaymentRequiredResponse(id, resourceUrl, meta, params = {}) {
  const payload = buildPaymentRequiredPayload(resourceUrl, meta);
  const useMcpV2 = Boolean(params && params._meta && params._meta["x402/mcp-v2"] === true);
  return jsonResponse(
    {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      },
    },
    useMcpV2 ? 200 : 402,
    {
      "PAYMENT-REQUIRED": encodeBase64Json(payload),
      "X-Payment-Required": "x402",
    }
  );
}

async function settleWithSingleFacilitator(facUrl, body, fetchFn) {
  const headers = { "Content-Type": "application/json" };
  let vResp;
  try {
    vResp = await fetchFn(`${facUrl}/verify`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (err) {
    return { ok: false, stage: "verify_network", retryable: true, detail: String(err) };
  }
  if (!vResp.ok) {
    const txt = await vResp.text();
    const retryable = vResp.status === 429 || vResp.status >= 500 || txt.includes("free_tier_exhausted");
    return { ok: false, stage: "verify", retryable, detail: txt };
  }
  const vJson = await vResp.json();
  if (!vJson.isValid && !vJson.valid) {
    return { ok: false, stage: "verify_rejected", retryable: JSON.stringify(vJson).includes("free_tier_exhausted"), detail: vJson };
  }

  let sResp;
  try {
    sResp = await fetchFn(`${facUrl}/settle`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (err) {
    return { ok: false, stage: "settle_network", retryable: true, detail: String(err) };
  }
  if (!sResp.ok) {
    const txt = await sResp.text();
    const retryable = sResp.status === 429 || sResp.status >= 500 || txt.includes("free_tier_exhausted");
    return { ok: false, stage: "settle", retryable, detail: txt };
  }
  const sJson = await sResp.json();
  if (sJson.success === false) {
    return { ok: false, stage: "settle_rejected", retryable: JSON.stringify(sJson).includes("free_tier_exhausted"), detail: sJson };
  }
  return { ok: true, facilitator: facUrl, detail: sJson };
}

export async function verifyAndSettle(paymentInput, resourceUrl, meta, facilitatorUrl, fetchFn, fallbackUrl = FALLBACK_FACILITATOR) {
  let paymentPayload;
  if (typeof paymentInput === "object" && paymentInput !== null && !Array.isArray(paymentInput)) {
    paymentPayload = paymentInput;
  } else if (typeof paymentInput === "string") {
    try {
      paymentPayload = decodeBase64Json(paymentInput);
    } catch {
      try {
        paymentPayload = JSON.parse(paymentInput);
      } catch {
        return { ok: false, stage: "decode", detail: "Malformed base64 PAYMENT-SIGNATURE header" };
      }
    }
  } else {
    return { ok: false, stage: "decode", detail: "Unsupported x402 payment payload" };
  }

  const paymentRequirements = buildPaymentRequiredPayload(resourceUrl, meta).accepts[0];
  const serverExtensions = buildBazaarExtension(meta);
  const body = { x402Version: 2, paymentPayload, paymentRequirements, serverExtensions };

  const primary = await settleWithSingleFacilitator(facilitatorUrl, body, fetchFn);
  if (primary.ok || !primary.retryable || !fallbackUrl || fallbackUrl === facilitatorUrl) {
    return primary;
  }
  return settleWithSingleFacilitator(fallbackUrl, body, fetchFn);
}

function buildOpenApiSpec(origin) {
  const makePaidGetOp = (operationId, meta) => ({
    get: {
      operationId,
      summary: meta.title,
      description: meta.description,
      "x-payment-info": {
        protocols: ["x402"],
        price: { mode: "fixed", currency: "USD", amount: meta.priceUsd },
      },
      parameters: Object.entries(meta.paramDocs || {}).map(([name, doc]) => ({
        name,
        in: "query",
        required: (meta.requiredParams || []).includes(name),
        description: doc.description || name,
        schema: { type: doc.type || "string" },
        ...(meta.input && meta.input.queryParams && meta.input.queryParams[name] !== undefined
          ? { example: String(meta.input.queryParams[name]) }
          : {}),
      })),
      responses: {
        "200": {
          description: "Paid public federal biotech archive intelligence result (includes PAYMENT-RESPONSE header)",
          headers: {
            "PAYMENT-RESPONSE": { description: "Base64-encoded x402 v2 settlement receipt", schema: { type: "string" } },
          },
          content: { "application/json": { schema: { type: "object" }, example: meta.outputExample } },
        },
        "402": {
          description: "Payment Required (x402 v2 Base Mainnet USDC; includes PAYMENT-REQUIRED header)",
          headers: {
            "PAYMENT-REQUIRED": { description: "Base64-encoded x402 v2 payment requirements", schema: { type: "string" } },
          },
          content: { "application/json": { schema: { type: "object" } } },
        },
      },
    },
  });

  return {
    openapi: "3.1.0",
    info: { title: "x402 Biotech Intel", version: VERSION, description: SERVER_DESCRIPTION },
    servers: [{ url: origin }],
    paths: {
      "/health": {
        get: {
          operationId: "getHealth",
          summary: "Service health and x402 payment configuration",
          responses: { "200": { description: "Service health status", content: { "application/json": { schema: { type: "object" } } } } },
        },
      },
      "/v1/biotech/pubmed-search": {
        get: {
          operationId: "searchPubmedCount",
          summary: "Free PubMed citation count and recent PMID lookup",
          parameters: [
            { name: "query", in: "query", required: true, description: "Biomedical query term", schema: { type: "string" } },
            { name: "limit", in: "query", required: false, description: "Number of recent PMIDs (1-10)", schema: { type: "string" } },
          ],
          responses: { "200": { description: "PubMed hit counts and PMIDs", content: { "application/json": { schema: { type: "object" } } } } },
        },
      },
      "/v1/biotech/trial-status": makePaidGetOp("getClinicalTrialStatus", BAZAAR_META.trialStatus),
      "/v1/biotech/fda-safety": makePaidGetOp("getFdaSafetyAndRecalls", BAZAAR_META.fdaSafety),
      "/v1/biotech/catalyst-brief": makePaidGetOp("getBiotechCatalystBrief", BAZAAR_META.catalystBrief),
    },
  };
}

function buildServerCard(origin) {
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: "io.github.importecuadorsa-maker/x402-biotech-intel",
    title: "x402 Biotech Intel",
    version: VERSION,
    description: SERVER_DESCRIPTION,
    websiteUrl: origin,
    remotes: [{ type: "streamable-http", url: `${origin}/mcp` }],
  };
}

function buildAgentCard(origin) {
  return {
    name: "x402 Biotech Intel",
    description: SERVER_DESCRIPTION,
    url: origin,
    version: VERSION,
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      { id: "trial-status", name: "ClinicalTrials.gov v2 Milestone Extractor", description: BAZAAR_META.trialStatus.description, tags: ["biotech", "clinicaltrials", "x402"] },
      { id: "fda-safety", name: "OpenFDA Drug Label, Recall & FAERS Aggregator", description: BAZAAR_META.fdaSafety.description, tags: ["openfda", "safety", "biotech", "x402"] },
      { id: "catalyst-brief", name: "Biotech Catalyst & Regulatory Brief", description: BAZAAR_META.catalystBrief.description, tags: ["biotech", "pubmed", "fda", "x402"] },
    ],
  };
}

function validatePaidRouteArgs(routeKey, args) {
  if (routeKey === "trialStatus") {
    const qc = validateBiotechTerm(args.query, "query");
    if (!qc.ok) return qc;
    return validateIntegerLimit(args.limit, 5, 1, 15, "limit");
  }
  if (routeKey === "fdaSafety") {
    const dc = validateBiotechTerm(args.drug, "drug");
    if (!dc.ok) return dc;
    return validateIntegerLimit(args.limit, 5, 1, 10, "limit");
  }
  if (routeKey === "catalystBrief") {
    const tc = validateBiotechTerm(args.target, "target");
    if (!tc.ok) return tc;
    return validateBiotechTerm(args.drug, "drug");
  }
  return { ok: false, reason: "Unknown route" };
}

async function handleMcpPost(request, facilitatorUrl, fetchFn, fallbackUrl = FALLBACK_FACILITATOR) {
  let msg;
  try {
    msg = await request.json();
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const id = msg?.id ?? null;
  const method = msg?.method;

  if (method === "initialize") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "x402-biotech-intel", version: VERSION },
      },
    });
  }
  if (method === "notifications/initialized") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (method === "tools/list") {
    return jsonResponse({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method === "tools/call") {
    const params = msg.params || {};
    const toolName = params.name;
    const args = params.arguments || {};

    if (toolName === "search_pubmed_count") {
      try {
        const data = await runPubmedSearch(args.query, args.limit, fetchFn);
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data },
        });
      } catch (err) {
        return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32602, message: String(err) } }, 400);
      }
    }

    const toolCfg = {
      get_clinical_trial_status: { key: "trialStatus", meta: BAZAAR_META.trialStatus, run: () => runTrialStatus(args.query, args.limit, fetchFn) },
      get_fda_safety_and_recalls: { key: "fdaSafety", meta: BAZAAR_META.fdaSafety, run: () => runFdaSafety(args.drug, args.limit, fetchFn) },
      get_biotech_catalyst_brief: { key: "catalystBrief", meta: BAZAAR_META.catalystBrief, run: () => runCatalystBrief(args.target, args.drug, fetchFn) },
    }[toolName];

    if (!toolCfg) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${toolName}` } }, 404);
    }

    const argCheck = validatePaidRouteArgs(toolCfg.key, args);
    if (!argCheck.ok) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32602, message: argCheck.reason } }, 400);
    }

    const paymentInput =
      (params._meta && params._meta["x402/payment"]) ||
      request.headers.get("PAYMENT-SIGNATURE") ||
      request.headers.get("X-PAYMENT") ||
      (params._meta && params._meta.x402Payment) ||
      args._x402_payment;

    const resourceUrl = `${new URL(request.url).origin}/mcp#${toolName}`;
    if (!paymentInput) {
      return mcpPaymentRequiredResponse(id, resourceUrl, toolCfg.meta, params);
    }

    const settlement = await verifyAndSettle(paymentInput, resourceUrl, toolCfg.meta, facilitatorUrl, fetchFn, fallbackUrl);
    if (!settlement.ok) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: 402, message: "Invalid or unsettled x402 payment", data: settlement.detail } }, 402);
    }

    try {
      const out = await toolCfg.run();
      const paymentResponseMeta = { success: true, network: BASE_NETWORK, settlement: settlement.detail };
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
            structuredContent: out,
            _meta: { "x402/payment-response": paymentResponseMeta },
          },
        },
        200,
        { "PAYMENT-RESPONSE": encodeBase64Json(paymentResponseMeta) }
      );
    } catch (err) {
      return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32000, message: String(err) } }, 502);
    }
  }
  return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }, 404);
}

export async function handleRequest(request, env = {}, fetchFn = fetch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const facilitatorUrl = (env && env.X402_FACILITATOR_URL) || DEFAULT_FACILITATOR;
  const fallbackUrl = (env && env.X402_FALLBACK_FACILITATOR) || FALLBACK_FACILITATOR;

  if (url.pathname === "/health") {
    return jsonResponse({
      status: "ok",
      service: "x402-biotech-intel",
      version: VERSION,
      x402Version: 2,
      mcpEndpoint: `${url.origin}/mcp`,
      network: BASE_NETWORK,
      payTo: PAY_TO,
    });
  }

  if (url.pathname === "/llms.txt") {
    const llms = [
      "# x402 Biotech Intel",
      "",
      "> Paid Remote MCP Server & Public Federal ClinicalTrials.gov / OpenFDA / PubMed Oracle (`eip155:8453`, Base Mainnet USDC).",
      "",
      `- Remote MCP (Streamable HTTP): ${url.origin}/mcp`,
      `- Free PubMed Citation Search: ${url.origin}/v1/biotech/pubmed-search?query=semaglutide&limit=5`,
      `- Paid ClinicalTrials.gov v2 Status ($0.025 USDC): ${url.origin}/v1/biotech/trial-status?query=tirzepatide`,
      `- Paid OpenFDA Safety & Recalls ($0.040 USDC): ${url.origin}/v1/biotech/fda-safety?drug=ozempic`,
      `- Paid Biotech Catalyst Brief ($0.080 USDC): ${url.origin}/v1/biotech/catalyst-brief?target=lilly&drug=tirzepatide`,
      `- Discovery Manifest: ${url.origin}/.well-known/x402.json`,
      `- x402 Resource Index: ${url.origin}/.well-known/x402`,
      `- OpenAPI 3.1 Spec: ${url.origin}/openapi.json`,
      `- MCP Server Card: ${url.origin}/.well-known/mcp/server-card.json`,
      `- A2A Agent Card: ${url.origin}/.well-known/agent-card.json`,
    ].join("\n");
    return new Response(llms, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS_HEADERS } });
  }

  if (url.pathname === "/.well-known/x402" && request.method === "GET") {
    return jsonResponse({
      version: 1,
      resources: [
        `${url.origin}/v1/biotech/trial-status`,
        `${url.origin}/v1/biotech/fda-safety`,
        `${url.origin}/v1/biotech/catalyst-brief`,
      ],
      instructions: `x402 v2 Base Mainnet (${BASE_NETWORK}) USDC biotech catalyst & FDA safety archive intel. Send GET requests to any resource above to receive HTTP 402 with PAYMENT-REQUIRED, inspect ${url.origin}/openapi.json, or connect via Streamable HTTP MCP at ${url.origin}/mcp.`,
    });
  }

  if (url.pathname === "/openapi.json" && request.method === "GET") {
    return jsonResponse(buildOpenApiSpec(url.origin));
  }

  if ((url.pathname === "/.well-known/mcp/server-card.json" || url.pathname === "/mcp/server-card") && request.method === "GET") {
    return jsonResponse(buildServerCard(url.origin));
  }

  if (url.pathname === "/.well-known/agent-card.json" && request.method === "GET") {
    return jsonResponse(buildAgentCard(url.origin));
  }

  if (url.pathname === "/.well-known/mcp.json") {
    return jsonResponse({
      name: "x402-biotech-intel",
      version: VERSION,
      transport: "streamable-http",
      url: `${url.origin}/mcp`,
      payment: { protocol: "x402", version: 2, network: BASE_NETWORK, asset: BASE_USDC, payTo: PAY_TO },
      tools: MCP_TOOLS,
    });
  }

  if (url.pathname === "/" || url.pathname === "/.well-known/x402.json" || url.pathname === "/.well-known/agent.json") {
    return jsonResponse({
      name: "x402-biotech-intel",
      version: VERSION,
      x402Version: 2,
      description: SERVER_DESCRIPTION,
      network: BASE_NETWORK,
      asset: BASE_USDC,
      payTo: PAY_TO,
      mcp_url: `${url.origin}/mcp`,
      bazaarDiscoverable: true,
      endpoints: [
        { method: "GET", path: "/v1/biotech/pubmed-search", query: { query: "semaglutide", limit: "5" }, price_usdc: "0", description: "Free PubMed citation count & recent PMIDs." },
        { method: "GET", path: "/v1/biotech/trial-status", query: { query: "tirzepatide", limit: "5" }, price_usdc: BAZAAR_META.trialStatus.priceUsd, description: BAZAAR_META.trialStatus.description },
        { method: "GET", path: "/v1/biotech/fda-safety", query: { drug: "ozempic", limit: "5" }, price_usdc: BAZAAR_META.fdaSafety.priceUsd, description: BAZAAR_META.fdaSafety.description },
        { method: "GET", path: "/v1/biotech/catalyst-brief", query: { target: "eli lilly", drug: "tirzepatide" }, price_usdc: BAZAAR_META.catalystBrief.priceUsd, description: BAZAAR_META.catalystBrief.description },
        { method: "POST", path: "/mcp", description: "Streamable HTTP MCP server (free tools/list + x402-gated paid tools/call)." },
      ],
    });
  }

  if (url.pathname === "/mcp") {
    if (request.method === "POST") {
      return handleMcpPost(request, facilitatorUrl, fetchFn, fallbackUrl);
    }
    return jsonResponse({ error: "Method Not Allowed", allowed: ["POST", "OPTIONS"] }, 405, { Allow: "POST, OPTIONS" });
  }

  if (url.pathname === "/v1/biotech/pubmed-search" && request.method === "GET") {
    const edgeCache = typeof caches !== "undefined" && caches?.default && fetchFn === fetch ? caches.default : null;
    const cacheKey = edgeCache ? new Request(url.toString(), { method: "GET" }) : null;
    if (edgeCache && cacheKey) {
      const hit = await edgeCache.match(cacheKey);
      if (hit) return hit;
    }
    try {
      const out = await runPubmedSearch(url.searchParams.get("query"), url.searchParams.get("limit"), fetchFn);
      const resp = jsonResponse(out, 200, { "Cache-Control": "public, max-age=300" });
      if (edgeCache && cacheKey) {
        try {
          await edgeCache.put(cacheKey, resp.clone());
        } catch {
          // Non-fatal if cache storage is unavailable
        }
      }
      return resp;
    } catch (err) {
      const msgText = String(err);
      const status = msgText.includes("INVALID_ARG") ? 400 : 502;
      return jsonResponse({ error: msgText }, status);
    }
  }

  const paidRoutes = {
    "/v1/biotech/trial-status": {
      key: "trialStatus",
      meta: BAZAAR_META.trialStatus,
      extractArgs: () => ({ query: url.searchParams.get("query"), limit: url.searchParams.get("limit") }),
      hasAnyParam: () => Boolean(url.searchParams.get("query") || url.searchParams.get("limit")),
      execute: (a) => runTrialStatus(a.query, a.limit, fetchFn),
    },
    "/v1/biotech/fda-safety": {
      key: "fdaSafety",
      meta: BAZAAR_META.fdaSafety,
      extractArgs: () => ({ drug: url.searchParams.get("drug"), limit: url.searchParams.get("limit") }),
      hasAnyParam: () => Boolean(url.searchParams.get("drug") || url.searchParams.get("limit")),
      execute: (a) => runFdaSafety(a.drug, a.limit, fetchFn),
    },
    "/v1/biotech/catalyst-brief": {
      key: "catalystBrief",
      meta: BAZAAR_META.catalystBrief,
      extractArgs: () => ({ target: url.searchParams.get("target"), drug: url.searchParams.get("drug") }),
      hasAnyParam: () => Boolean(url.searchParams.get("target") || url.searchParams.get("drug")),
      execute: (a) => runCatalystBrief(a.target, a.drug, fetchFn),
    },
  };

  const route = paidRoutes[url.pathname];
  if (route && request.method === "GET") {
    const args = route.extractArgs();
    const canonicalResourceUrl = `${url.origin}${url.pathname}`;
    const paymentHeader = request.headers.get("PAYMENT-SIGNATURE") || request.headers.get("X-PAYMENT");

    if (!paymentHeader) {
      if (route.hasAnyParam()) {
        const argCheck = validatePaidRouteArgs(route.key, args);
        if (!argCheck.ok) return jsonResponse({ error: argCheck.reason }, 400);
      }
      return paymentRequiredResponse(canonicalResourceUrl, route.meta);
    }

    const argCheck = validatePaidRouteArgs(route.key, args);
    if (!argCheck.ok) return jsonResponse({ error: argCheck.reason }, 400);

    const settlement = await verifyAndSettle(paymentHeader, canonicalResourceUrl, route.meta, facilitatorUrl, fetchFn, fallbackUrl);
    if (!settlement.ok) {
      return jsonResponse({ error: "Invalid or unsettled x402 payment", detail: settlement.detail }, 402);
    }

    try {
      const result = await route.execute(args);
      return jsonResponse({ paid: true, result }, 200, {
        "PAYMENT-RESPONSE": encodeBase64Json({ success: true, network: BASE_NETWORK, settlement: settlement.detail }),
      });
    } catch (err) {
      return jsonResponse({ error: `Upstream biotech archive fetch failed: ${String(err)}` }, 502);
    }
  }

  return jsonResponse({ error: "Not Found" }, 404);
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
