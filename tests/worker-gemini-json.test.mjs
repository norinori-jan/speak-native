import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/worker.js";

test("Gemini proxy requests JSON output and a sufficient token budget", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamRequest;
  globalThis.fetch = async (url, options) => {
    upstreamRequest = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"summary":"ok","facts":[]}' }] } }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const response = await worker.fetch(new Request("https://worker.test/gemini-proxy", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Origin": "https://norinori-jan.github.io"
      },
      body: JSON.stringify({
        messages: [
          { role: "system", content: "Return JSON only." },
          { role: "user", content: "quiet folk song" }
        ]
      })
    }), {
      GEMINI_KEY: "test-secret",
      ALLOWED_ORIGINS: "https://norinori-jan.github.io"
    });

    assert.equal(response.status, 200);
    assert.match(upstreamRequest.url, /gemini-3\.8-flash:generateContent$/);
    assert.equal(upstreamRequest.options.headers["x-goog-api-key"], "test-secret");
    assert.equal(upstreamRequest.body.generationConfig.responseMimeType, "application/json");
    assert.equal(upstreamRequest.body.generationConfig.maxOutputTokens, 4096);
    assert.equal(upstreamRequest.body.generationConfig.temperature, 0.2);
    assert.equal(upstreamRequest.body.systemInstruction.parts[0].text, "Return JSON only.");
    assert.equal(upstreamRequest.body.contents[0].parts[0].text, "quiet folk song");
    const forwarded = await response.json();
    assert.equal(forwarded.candidates[0].content.parts[0].text, '{"summary":"ok","facts":[]}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini proxy caps caller token requests at the Worker maximum", async () => {
  const originalFetch = globalThis.fetch;
  let sentBody;
  globalThis.fetch = async (_url, options) => {
    sentBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ candidates: [] }), { status: 200 });
  };

  try {
    await worker.fetch(new Request("https://worker.test/gemini-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "test" }],
        generationConfig: { maxOutputTokens: 9000 }
      })
    }), { GEMINI_KEY: "test-secret" });

    assert.equal(sentBody.generationConfig.maxOutputTokens, 4096);
    assert.equal(sentBody.generationConfig.responseMimeType, "application/json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
