import { readFileSync } from "node:fs";
try {
  for (const l of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_0-9]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {}
const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
console.log("node", process.version, "| key loaded:", Boolean(key), "| length:", key?.length, "| model:", model);
for (let i = 1; i <= 3; i++) {
  const t = Date.now();
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ contents: [{ parts: [{ text: "Say hello in five words" }] }] }),
    });
    const data = await res.json();
    console.log(`#${i}`, res.status, `${Date.now() - t} ms`, data.candidates?.[0]?.content?.parts?.[0]?.text ?? JSON.stringify(data).slice(0, 300));
  } catch (e) {
    console.log(`#${i} FAIL after ${Date.now() - t} ms:`, e.name, e.message, e.cause?.code ?? "");
  }
}