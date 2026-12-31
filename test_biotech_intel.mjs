import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BASE_NETWORK,
  BASE_USDC,
  PAY_TO,
  VERSION,
  handleRequest,
  normalizeClinicalStudies,
  summarizeOpenFdaData,
  validateBiotechTerm,
} from "./worker.js";

function b64Json(obj) {
  return btoa(JSON.stringify(obj));
}

async function runTests() {
  // 1. Health & /llms.txt
  const rHealth = await handleRequest(new Request("https://bio.example/health"));
  assert.equal(rHealth.status, 200);
  const hJson = await rHealth.json();
  assert.equal(hJson.service, "x402-biotech-intel");
  assert.equal(hJson.network, BASE_NETWORK);
  assert.equal(hJson.payTo, PAY_TO);

  const rLlms = await handleRequest(new Request("https://bio.example/llms.txt"));
  assert.equal(rLlms.status, 200);
  assert.ok((await rLlms.text()).includes("/v1/biotech/catalyst-brief"));

  // 2. Strict term validation (rejects URL/injection payloads)
  assert.equal(validateBiotechTerm("tirzepatide", "drug").ok, true);
  assert.equal(validateBiotechTerm("https://evil.internal/ssrf", "drug").ok, false);
  assert.equal(validateBiotechTerm("../etc/passwd", "query").ok, false);

  // 3. Bare URL 402 discovery + pre-settlement 400 validation
  for (const path of ["/v1/biotech/trial-status", "/v1/biotech/fda-safety", "/v1/biotech/catalyst-brief"]) {
    const rBare402 = await handleRequest(new Request(`https://bio.example${path}`));
    assert.equal(rBare402.status, 402);
    const hdr = rBare402.headers.get("PAYMENT-REQUIRED");
    assert.ok(hdr);
    const parsed = JSON.parse(atob(hdr));
    assert.equal(parsed.accepts[0].asset, BASE_USDC);
    assert.equal(parsed.accepts[0].asset.length, 42);
  }
  const rBadArg = await handleRequest(new Request("https://bio.example/v1/biotech/fda-safety?drug=http://127.0.0.1"));
  assert.equal(rBadArg.status, 400);

  const rPaidMissing = await handleRequest(
    new Request("https://bio.example/v1/biotech/fda-safety", { headers: { "PAYMENT-SIGNATURE": b64Json({ sig: "mock" }) } })
  );
  assert.equal(rPaidMissing.status, 400);

  // 4. Unpaid REST 402 canonical URL & Bazaar schema
  const r402 = await handleRequest(new Request("https://bio.example/v1/biotech/catalyst-brief?target=lilly&drug=tirzepatide"));
  assert.equal(r402.status, 402);
  const body402 = await r402.json();
  assert.equal(body402.x402Version, 2);
  assert.equal(body402.resource.url, "https://bio.example/v1/biotech/catalyst-brief");
  assert.equal(body402.accepts[0].amount, "80000");
  assert.ok(body402.extensions.bazaar.info.description.includes("Use this when"));

  // 5. Full mockFetch integration for PubMed, ClinicalTrials.gov v2, OpenFDA (including 404 recalls), and @x402/mcp v2
  let seenSettleBody = null;
  const mockFetch = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/verify")) return new Response(JSON.stringify({ isValid: true }), { status: 200 });
    if (u.endsWith("/settle")) {
      seenSettleBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ success: true, transaction: "0xmocktx" }), { status: 200 });
    }
    if (u.startsWith("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi")) {
      return new Response(
        JSON.stringify({ esearchresult: { count: "1842", idlist: ["39812345", "39812301"] } }),
        { status: 200 }
      );
    }
    if (u.startsWith("https://clinicaltrials.gov/api/v2/studies")) {
      return new Response(
        JSON.stringify({
          totalCount: 42,
          studies: [
            {
              protocolSection: {
                identificationModule: { nctId: "NCT04184622", briefTitle: "SURMOUNT-1 Tirzepatide Phase 3" },
                statusModule: {
                  overallStatus: "ACTIVE_NOT_RECRUITING",
                  primaryCompletionDateStruct: { date: "2027-03-15" },
                },
                designModule: { phases: ["PHASE3"], studyType: "INTERVENTIONAL", enrollmentInfo: { count: 2539 } },
                sponsorCollaboratorsModule: { leadSponsor: { name: "Eli Lilly and Company" } },
                conditionsModule: { conditions: ["Obesity"] },
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (u.startsWith("https://api.fda.gov/drug/label.json")) {
      return new Response(
        JSON.stringify({
          results: [
            {
              openfda: { brand_name: ["ZEPBOUND"], generic_name: ["TIRZEPATIDE"], manufacturer_name: ["Eli Lilly"] },
              boxed_warning: ["WARNING: RISK OF THYROID C-CELL TUMORS"],
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (u.startsWith("https://api.fda.gov/drug/enforcement.json")) {
      return new Response(JSON.stringify({ error: { code: "NOT_FOUND" } }), { status: 404 });
    }
    if (u.startsWith("https://api.fda.gov/drug/event.json")) {
      return new Response(JSON.stringify({ results: [{ term: "NAUSEA", count: 4210 }] }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };

  // Free PubMed
  const rPubmed = await handleRequest(new Request("https://bio.example/v1/biotech/pubmed-search?query=tirzepatide&limit=2"), {}, mockFetch);
  assert.equal(rPubmed.status, 200);
  const pubJson = await rPubmed.json();
  assert.equal(pubJson.total_count, 1842);
  assert.deepEqual(pubJson.returned_pmids, ["39812345", "39812301"]);

  // Paid ClinicalTrials REST
  const rTrials = await handleRequest(
    new Request("https://bio.example/v1/biotech/trial-status?query=tirzepatide&limit=5", {
      headers: { "PAYMENT-SIGNATURE": b64Json({ sig: "mock" }) },
    }),
    {},
    mockFetch
  );
  assert.equal(rTrials.status, 200);
  assert.ok(seenSettleBody && seenSettleBody.serverExtensions && seenSettleBody.serverExtensions.bazaar);
  const trialsJson = await rTrials.json();
  assert.equal(trialsJson.result.phase3_count, 1);
  assert.equal(trialsJson.result.trials[0].nct_id, "NCT04184622");

  // Paid OpenFDA REST (with 404 zero-recalls handled cleanly)
  const rFda = await handleRequest(
    new Request("https://bio.example/v1/biotech/fda-safety?drug=tirzepatide", {
      headers: { "PAYMENT-SIGNATURE": b64Json({ sig: "mock" }) },
    }),
    {},
    mockFetch
  );
  assert.equal(rFda.status, 200);
  const fdaJson = await rFda.json();
  assert.equal(fdaJson.result.has_boxed_warning, true);
  assert.equal(fdaJson.result.recall_count, 0);
  assert.equal(fdaJson.result.top_faers_reactions[0].term, "NAUSEA");

  // Paid Biotech Catalyst Brief via @x402/mcp v2
  const rMcpV2Unpaid = await handleRequest(
    new Request("https://bio.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_biotech_catalyst_brief", arguments: { target: "eli lilly", drug: "tirzepatide" }, _meta: { "x402/mcp-v2": true } },
      }),
    })
  );
  assert.equal(rMcpV2Unpaid.status, 200);
  assert.equal((await rMcpV2Unpaid.json()).result.isError, true);

  const rMcpPaid = await handleRequest(
    new Request("https://bio.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "get_biotech_catalyst_brief",
          arguments: { target: "eli lilly", drug: "tirzepatide" },
          _meta: { "x402/payment": { sig: "mock" } },
        },
      }),
    }),
    {},
    mockFetch
  );
  assert.equal(rMcpPaid.status, 200);
  const mcpPaidJson = await rMcpPaid.json();
  assert.ok(mcpPaidJson.result._meta["x402/payment-response"].success);
  assert.equal(mcpPaidJson.result.structuredContent.active_phase3_trials, 1);
  assert.equal(mcpPaidJson.result.structuredContent.pubmed_total_count, 1842);

  // 6. Discovery manifests & server.json limits
  const rOpenapi = await handleRequest(new Request("https://bio.example/openapi.json"));
  assert.equal(rOpenapi.status, 200);
  assert.equal((await rOpenapi.json()).paths["/v1/biotech/catalyst-brief"].get["x-payment-info"].price.amount, "0.080");

  const rWk402 = await handleRequest(new Request("https://bio.example/.well-known/x402"));
  assert.equal(rWk402.status, 200);
  assert.equal((await rWk402.json()).resources.length, 3);

  const rCard = await handleRequest(new Request("https://bio.example/.well-known/mcp/server-card.json"));
  assert.equal(rCard.status, 200);
  assert.equal((await rCard.json()).name, "io.github.importecuadorsa-maker/x402-biotech-intel");

  const rA2a = await handleRequest(new Request("https://bio.example/.well-known/agent-card.json"));
  assert.equal(rA2a.status, 200);
  assert.equal((await rA2a.json()).skills.length, 3);

  assert.equal((await handleRequest(new Request("https://bio.example/mcp", { method: "GET" }))).status, 405);

  const srvJson = JSON.parse(readFileSync(new URL("./server.json", import.meta.url), "utf8"));
  assert.ok(srvJson.description.length <= 100);
  assert.equal(srvJson.version, VERSION);

  // 7. Pure helper edge checks
  assert.equal(normalizeClinicalStudies({ studies: [] }, "none").returned_count, 0);
  const fdaRecallFlag = summarizeOpenFdaData({
    drug: "test",
    labelJson: null,
    recallJson: { results: [{ classification: "Class I", recall_number: "D-001" }] },
    eventJson: null,
  });
  assert.ok(fdaRecallFlag.safety_flags.includes("CLASS_I_RECALL_HISTORY"));

  const fdaClassII = summarizeOpenFdaData({
    drug: "test2",
    labelJson: null,
    recallJson: { results: [{ classification: "Class II", recall_number: "D-002" }] },
    eventJson: null,
  });
  assert.equal(fdaClassII.safety_flags.includes("CLASS_I_RECALL_HISTORY"), false);
  assert.ok(fdaClassII.safety_flags.includes("FDA_RECALL_HISTORY"));

  // 8. Automatic Europe PMC fallback when NCBI PubMed returns HTTP 429
  const rFallback = await handleRequest(
    new Request("https://bio.example/v1/biotech/pubmed-search?query=semaglutide&limit=2"),
    {},
    async (url) => {
      const u = String(url);
      if (u.startsWith("https://eutils.ncbi.nlm.nih.gov/")) return new Response("Too Many Requests", { status: 429 });
      if (u.startsWith("https://www.ebi.ac.uk/europepmc/webservices/rest/search")) {
        return new Response(
          JSON.stringify({
            hitCount: 3421,
            resultList: { result: [{ pmid: "39876543" }, { pmid: "39876544" }] },
          }),
          { status: 200 }
        );
      }
      if (u.startsWith("https://api.openalex.org/works")) {
        return new Response("Unavailable", { status: 503 });
      }
      throw new Error(`Unexpected fallback URL: ${u}`);
    }
  );
  assert.equal(rFallback.status, 200);
  const fbJson = await rFallback.json();
  assert.equal(fbJson.source, "europe_pmc_fallback");
  assert.equal(fbJson.total_count, 3421);
  assert.deepEqual(fbJson.returned_pmids, ["39876543", "39876544"]);

  // 9. Hedged OpenAlex fallback when both NCBI PubMed and Europe PMC fail
  const rOaFallback = await handleRequest(
    new Request("https://bio.example/v1/biotech/pubmed-search?query=semaglutide&limit=2"),
    {},
    async (url) => {
      const u = String(url);
      if (u.startsWith("https://eutils.ncbi.nlm.nih.gov/")) return new Response("Too Many Requests", { status: 429 });
      if (u.startsWith("https://www.ebi.ac.uk/europepmc/")) return new Response("Gateway Timeout", { status: 504 });
      if (u.startsWith("https://api.openalex.org/works")) {
        return new Response(
          JSON.stringify({
            meta: { count: 4100 },
            results: [
              { id: "https://openalex.org/W1001", ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/39990001" } },
              { id: "https://openalex.org/W1002", ids: {} },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fallback URL: ${u}`);
    }
  );
  assert.equal(rOaFallback.status, 200);
  const oaJson = await rOaFallback.json();
  assert.equal(oaJson.source, "openalex_fallback");
  assert.equal(oaJson.total_count, 4100);
  assert.deepEqual(oaJson.returned_pmids, ["39990001", "W1002"]);

  console.log("ALL 10 x402-biotech-intel TESTS PASSED");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
