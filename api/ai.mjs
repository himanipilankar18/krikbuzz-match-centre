import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_TIMEOUT_MS = 6000;
const ABUSE_PATTERN = /\b(?:idiot|stupid|moron|shut up|hate you|loser|dumbass|scumbag|trash|pathetic|kill yourself|kys)\b/i;

export function loadDotEnv(filePath = resolve(process.cwd(), ".env")) {
  try {
    const raw = readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("Could not read .env file:", error.message);
    }
  }
}

function getProviderConfig() {
  if (process.env.GEMINI_API_KEY) {
    return {
      kind: "gemini",
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      kind: "openai_compat",
      apiKey: process.env.GROQ_API_KEY,
      baseUrl: "https://api.groq.com/openai/v1/chat/completions",
      model: process.env.GROQ_MODEL || "llama-3.1-8b-instant",
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      kind: "openai_compat",
      apiKey: process.env.OPENROUTER_API_KEY,
      baseUrl: "https://openrouter.ai/api/v1/chat/completions",
      model: process.env.OPENROUTER_MODEL || "google/gemini-2.0-flash-001",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      kind: "openai_compat",
      apiKey: process.env.OPENAI_API_KEY,
      baseUrl: "https://api.openai.com/v1/chat/completions",
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.LOVABLE_API_KEY) {
    return {
      kind: "openai_compat",
      apiKey: process.env.LOVABLE_API_KEY,
      baseUrl: "https://ai.gateway.lovable.dev/v1/chat/completions",
      model: process.env.LOVABLE_MODEL || "google/gemini-2.5-flash",
    };
  }
  return null;
}

export function isAiConfigured() {
  return getProviderConfig() !== null;
}

let lastLlmErrorLogAt = 0;
let commentaryCooldownUntil = 0;
const commentaryCache = new Map();
const dailyCounters = { date: new Date().toISOString().slice(0, 10), counts: {} };

function countAiCall(task) {
  const today = new Date().toISOString().slice(0, 10);
  if (dailyCounters.date !== today) {
    dailyCounters.date = today;
    dailyCounters.counts = {};
  }
  dailyCounters.counts[task] = (dailyCounters.counts[task] ?? 0) + 1;
}

export function getAiStats() {
  return { date: dailyCounters.date, counts: { ...dailyCounters.counts } };
}

function logLlmFailure(provider, status, detail = "", elapsedMs = 0) {
  const now = Date.now();
  if (now - lastLlmErrorLogAt < 30_000) return;
  lastLlmErrorLogAt = now;
  console.warn(`[ai] ${provider.kind} (${provider.model}) request failed: ${status}${detail ? ` — ${detail}` : ""} (${elapsedMs}ms)`);
}

function noteRateLimit(response) {
  if (response.status !== 429) return;
  const retryAfter = Number(response.headers.get("retry-after"));
  const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 12_000;
  commentaryCooldownUntil = Date.now() + Math.min(waitMs, 60_000);
}

async function callLlmOnce(provider, { system, user, json = false, maxTokens = 160, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider.kind === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: json ? 0.1 : 0.6,
            maxOutputTokens: maxTokens,
            ...(json ? { responseMimeType: "application/json" } : {}),
          },
        }),
      });
      if (!response.ok) {
        noteRateLimit(response);
        logLlmFailure(provider, `HTTP ${response.status}`, "Check GEMINI_API_KEY and GEMINI_MODEL in .env", Date.now() - started);
        return { text: null, retryable: response.status === 429 };
      }
      const data = await response.json();
      return { text: data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null, retryable: false };
    }

    const useJsonFormat = json && !provider.model.includes("gpt-oss");
    const response = await fetch(provider.baseUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${provider.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: provider.model,
        temperature: json ? 0.1 : 0.6,
        max_tokens: provider.model.includes("gpt-oss") ? Math.max(maxTokens, 320) : maxTokens,
        ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!response.ok) {
      noteRateLimit(response);
      logLlmFailure(provider, `HTTP ${response.status}`, "", Date.now() - started);
      return { text: null, retryable: response.status === 429 };
    }
    const data = await response.json();
    return { text: data?.choices?.[0]?.message?.content?.trim() || null, retryable: false };
  } catch (error) {
    logLlmFailure(provider, error?.name || "error", error?.message || "request failed", Date.now() - started);
    const aborted = error?.name === "AbortError" || error?.name === "TimeoutError";
    return { text: null, retryable: aborted };
  } finally {
    clearTimeout(timer);
  }
}

async function callLlm(options, task = "general") {
  const provider = getProviderConfig();
  if (!provider) return null;

  countAiCall(task);
  const first = await callLlmOnce(provider, options);
  if (first.text) return first.text;
  if (!first.retryable || provider.kind !== "gemini") return null;

  const fallback = process.env.GEMINI_MODEL_FALLBACK?.trim();
  if (!fallback) return null;

  const second = await callLlmOnce({ ...provider, model: fallback }, options);
  return second.text;
}

function parseJsonSafe(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

export async function moderateChatMessage(text) {
  if (ABUSE_PATTERN.test(text)) {
    return { allowed: false, reason: "That message was blocked. Keep it friendly." };
  }

  if (!isAiConfigured()) {
    return { allowed: true };
  }

  const raw = await callLlm({
    system:
      "You are a sports chat moderator for a live cricket match. " +
      "Block harassment, hate speech, slurs, profanity, threats, spam, or personal attacks. " +
      "Allow normal cricket banter, cheering, and friendly rivalry. " +
      'Respond ONLY with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
    user: `Message: ${JSON.stringify(text)}`,
    json: true,
    maxTokens: 60,
    timeoutMs: 6000,
  }, "moderation");

  if (!raw) return { allowed: true };

  const parsed = parseJsonSafe(raw);
  if (parsed && parsed.allowed === false) {
    return { allowed: false, reason: "That message was blocked. Keep it friendly." };
  }
  return { allowed: true };
}

export async function generateBallCommentary(ball) {
  if (!isAiConfigured()) return null;
  if (Date.now() < commentaryCooldownUntil) return null;

  const ballData = {
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBat: ball.runsBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    wicket: ball.wicket,
    dismissal: ball.dismissal ?? null,
    score: `${ball.scoreboard.runs}/${ball.scoreboard.wickets}`,
    team: ball.scoreboard.battingTeam.short,
    target: ball.scoreboard.target,
  };

  const ballKey = createHash("sha256")
    .update(JSON.stringify({
      runsBat: ballData.runsBat,
      extraType: ballData.extraType,
      extraRuns: ballData.extraRuns,
      wicket: ballData.wicket,
      dismissal: ballData.dismissal,
      batter: ballData.batter,
      bowler: ballData.bowler,
    }))
    .digest("hex");

  const cached = commentaryCache.get(ballKey);
  if (cached) return cached;

  const text = await callLlm({
    system:
      "You are a live cricket TV commentator. Write exactly ONE crisp, vivid sentence (max 18 words) describing this ball. " +
      "Use ONLY the facts in the JSON. Never invent player stats, fielding positions not implied, or extra events. No quotes or markdown.",
    user: JSON.stringify(ballData),
    json: false,
    maxTokens: 60,
    timeoutMs: 30000,
  }, "commentary");

  if (!text) return null;
  const cleaned = text.replace(/^["']|["']$/g, "").replace(/\s+/g, " ").trim();
  if (commentaryCache.size >= 300) {
    const oldestKey = commentaryCache.keys().next().value;
    if (oldestKey) commentaryCache.delete(oldestKey);
  }
  commentaryCache.set(ballKey, cleaned);
  return cleaned;
}

function buildMatchContext(match) {
  const { scoreboard } = match;
  return {
    fixture: scoreboard.fixture,
    innings: scoreboard.innings,
    battingTeam: scoreboard.battingTeam.name,
    bowlingTeam: scoreboard.bowlingTeam.name,
    score: `${scoreboard.runs}/${scoreboard.wickets}`,
    runs: scoreboard.runs,
    wickets: scoreboard.wickets,
    overs: `${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6}`,
    legalBalls: scoreboard.legalBalls,
    runRate: Number(scoreboard.runRate.toFixed(2)),
    target: scoreboard.target,
    requiredRate: scoreboard.requiredRate !== null ? Number(scoreboard.requiredRate.toFixed(2)) : null,
    firstInningsTotal: match.inningsRuns?.[0] ?? null,
    battingCard: match.battingCard.map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      out: b.out,
      striker: b.striker,
    })),
    bowlingCard: match.bowlingCard.map((b) => ({
      name: b.name,
      overs: b.overs,
      runs: b.runs,
      wickets: b.wickets,
    })),
    fallOfWickets: match.fallOfWickets ?? [],
    overSummaries: match.overSummaries ?? [],
    recentBalls: match.balls.slice(-12).map((b) => ({
      seq: b.seq,
      overBall: `${b.over}.${b.ballInOver}`,
      batter: b.batter,
      bowler: b.bowler,
      runsBat: b.runsBat,
      extraType: b.extraType,
      extraRuns: b.extraRuns,
      wicket: b.wicket,
      dismissal: b.dismissal ?? null,
    })),
  };
}

function deterministicAnswer(question, match, source) {
  const query = question.toLowerCase();
  const { scoreboard } = match;

  if (/who will win|predict.*winner|weather|rain|pitch report|other match|ipl|world cup|kohli|rohit|bumrah/.test(query)) {
    return {
      answer: "I can only answer questions from this match's stored ball-by-ball data. I can't predict outcomes or answer outside trivia.",
      source,
      refused: true,
    };
  }

  for (const batter of match.battingCard) {
    if (query.includes(batter.name.toLowerCase())) {
      const status = batter.out ? "out" : "not out";
      return {
        answer: `${batter.name} has scored ${batter.runs} runs off ${batter.balls} balls (${batter.fours} fours, ${batter.sixes} sixes, ${status}).`,
        source,
        refused: false,
      };
    }
  }

  for (const bowler of match.bowlingCard) {
    if (query.includes(bowler.name.toLowerCase())) {
      return {
        answer: `${bowler.name} has bowled ${bowler.overs} overs, conceding ${bowler.runs} runs and taking ${bowler.wickets} wicket${bowler.wickets === 1 ? "" : "s"}.`,
        source,
        refused: false,
      };
    }
  }

  if (/top scorer|most runs|highest score/.test(query)) {
    const top = [...match.battingCard].sort((a, b) => b.runs - a.runs)[0];
    return {
      answer: top ? `${top.name} is the top scorer with ${top.runs} from ${top.balls} balls.` : "No batter has faced a ball yet.",
      source,
      refused: false,
    };
  }

  if (/most wickets|top bowler|best bowler|leading wicket/.test(query)) {
    const top = [...match.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
    return {
      answer: top ? `${top.name} leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? "" : "s"} for ${top.runs} runs in ${top.overs} overs.` : "No bowler has bowled a ball yet.",
      source,
      refused: false,
    };
  }

  if (/run rate|scoring rate|required rate/.test(query)) {
    const req = scoreboard.requiredRate !== null ? ` Required rate is ${scoreboard.requiredRate.toFixed(2)}.` : "";
    return { answer: `${scoreboard.battingTeam.short} are scoring at ${scoreboard.runRate.toFixed(2)} runs per over.${req}`, source, refused: false };
  }

  if (/how many sixes|number of sixes|sixes/.test(query)) {
    const sixes = match.battingCard.reduce((sum, batter) => sum + batter.sixes, 0);
    return { answer: `${scoreboard.battingTeam.name} have hit ${sixes} six${sixes === 1 ? "" : "es"} so far.`, source, refused: false };
  }

  if (/how many fours|number of fours|fours|boundaries/.test(query)) {
    const fours = match.battingCard.reduce((sum, batter) => sum + batter.fours, 0);
    return { answer: `${scoreboard.battingTeam.name} have hit ${fours} four${fours === 1 ? "" : "s"} so far.`, source, refused: false };
  }

  if (/last ball|previous ball|what just happened/.test(query)) {
    const last = match.balls[match.balls.length - 1];
    if (!last) return { answer: "No balls have been bowled yet.", source, refused: false };
    return {
      answer: `Ball ${last.over}.${last.ballInOver}: ${last.bowler} to ${last.batter} — ${last.commentary}`,
      source,
      refused: false,
    };
  }

  if (/score|runs|wickets|overs|target|chasing/.test(query)) {
    return {
      answer: `${scoreboard.battingTeam.name} are ${scoreboard.runs}/${scoreboard.wickets} after ${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6} overs${scoreboard.target === null ? "" : `, chasing ${scoreboard.target}`}.`,
      source,
      refused: false,
    };
  }

  return {
    answer: "I can answer questions about this match's score, batters, bowlers, run rate, boundaries, or recent balls.",
    source,
    refused: true,
  };
}

export async function answerMatchQuestion(question, match) {
  const source = `Based on balls 1 to ${match.sequence}`;
  if (!isAiConfigured()) {
    return deterministicAnswer(question, match, source);
  }

  const context = buildMatchContext(match);
  const raw = await callLlm({
    system:
      "You are Krikbuzz Live's grounded match Q&A assistant. " +
      "Answer the user's question using ONLY the JSON match data provided. " +
      "NEVER invent, guess, or extrapolate any number, player, or fact not in the JSON. " +
      "If the question asks to predict the winner, asks about weather/other matches/outside trivia, or cannot be answered from the JSON, " +
      'set "refused": true and explain briefly that it is not in the match data. ' +
      'Respond ONLY with JSON: {"answer": "concise 1-2 sentence answer", "refused": boolean}.',
    user: `Match Data:\n${JSON.stringify(context)}\n\nQuestion: ${question}`,
    json: true,
    maxTokens: 160,
    timeoutMs: 12000,
  }, "ask");

  const parsed = parseJsonSafe(raw);
  if (parsed && typeof parsed.answer === "string" && parsed.answer.trim()) {
    return {
      answer: parsed.answer.trim(),
      source,
      refused: Boolean(parsed.refused),
    };
  }

  return deterministicAnswer(question, match, source);
}

export async function generateInningsHighlights(match, scoreboard, result) {
  const fallback = [
    `${scoreboard.battingTeam.short}: ${scoreboard.runs}/${scoreboard.wickets}`,
    `${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6} overs completed`,
    result,
  ];
  if (!isAiConfigured()) return fallback;

  const summaryData = {
    team: scoreboard.battingTeam.name,
    score: `${scoreboard.runs}/${scoreboard.wickets}`,
    overs: `${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6}`,
    result,
    topBatters: [...match.battingCard].sort((a, b) => b.runs - a.runs).slice(0, 3),
    topBowlers: [...match.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2),
  };

  const raw = await callLlm({
    system:
      "Summarize this completed cricket innings in exactly 3 short bullet highlights (max 12 words each) using ONLY the JSON data. " +
      'Respond ONLY with JSON: {"highlights": ["...", "...", "..."]}.',
    user: JSON.stringify(summaryData),
    json: true,
    maxTokens: 140,
    timeoutMs: 15000,
  }, "highlights");

  const parsed = parseJsonSafe(raw);
  if (parsed && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
    return parsed.highlights.map((item) => String(item).trim()).filter(Boolean);
  }
  return fallback;
}

let cachedCatchup = { seq: -1, fixtureNumber: -1, promise: null, value: null };

function deterministicCatchup(match) {
  const { scoreboard } = match;
  if (scoreboard.legalBalls === 0 && match.balls.length === 0) {
    return {
      summary: `${scoreboard.battingTeam.name} are ready to open against ${scoreboard.bowlingTeam.name}.`,
      bullets: ["Fresh innings about to begin", `${scoreboard.battingTeam.short} batting first`],
      source: "template",
    };
  }
  const overs = `${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6}`;
  const topBatter = [...match.battingCard].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...match.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bullets = [
    `${scoreboard.battingTeam.short} are ${scoreboard.runs}/${scoreboard.wickets} in ${overs} overs (RR ${scoreboard.runRate.toFixed(2)})`,
    topBatter ? `Top scorer: ${topBatter.name} (${topBatter.runs} off ${topBatter.balls})` : "Opening batters at the crease",
    topBowler ? `Top bowler: ${topBowler.name} (${topBowler.wickets}/${topBowler.runs})` : "Bowling attack settling in",
  ];
  if (scoreboard.target !== null) {
    bullets.push(`Chasing ${scoreboard.target} · Need ${Math.max(0, scoreboard.target - scoreboard.runs)} more`);
  }
  return {
    summary: `${scoreboard.battingTeam.name} are ${scoreboard.runs}/${scoreboard.wickets} after ${overs} overs${scoreboard.target !== null ? ` chasing ${scoreboard.target}` : ""}.`,
    bullets: bullets.slice(0, 3),
    source: "template",
  };
}

export async function generateMatchCatchupSummary(match) {
  const fallback = deterministicCatchup(match);
  if (!isAiConfigured() || (match.scoreboard.legalBalls === 0 && match.balls.length === 0)) {
    return fallback;
  }

  if (
    cachedCatchup.fixtureNumber === match.fixtureNumber &&
    cachedCatchup.value &&
    match.sequence - cachedCatchup.seq < 4
  ) {
    return cachedCatchup.value;
  }
  if (cachedCatchup.fixtureNumber === match.fixtureNumber && cachedCatchup.promise) {
    return cachedCatchup.promise;
  }

  const context = buildMatchContext(match);
  const run = (async () => {
    const raw = await callLlm({
      system:
        "You are Krikbuzz Live's match-centre host welcoming a fan who just tuned in. " +
        "Using ONLY the JSON match data, write a crisp 1-sentence overview and 3 short bullet highlights (max 12 words each) of what has happened so far. " +
        "Never invent any stat, player, or event not in the JSON. " +
        'Respond ONLY with JSON: {"summary": "...", "bullets": ["...", "...", "..."]}.',
      user: JSON.stringify(context),
      json: true,
      maxTokens: 180,
      timeoutMs: 15000,
    }, "catchup");
    const parsed = parseJsonSafe(raw);
    if (parsed && typeof parsed.summary === "string" && Array.isArray(parsed.bullets) && parsed.bullets.length > 0) {
      const result = {
        summary: parsed.summary.trim(),
        bullets: parsed.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 3),
        source: "ai",
      };
      cachedCatchup = { seq: match.sequence, fixtureNumber: match.fixtureNumber, promise: null, value: result };
      return result;
    }
    cachedCatchup = { seq: match.sequence, fixtureNumber: match.fixtureNumber, promise: null, value: fallback };
    return fallback;
  })();

  cachedCatchup = { ...cachedCatchup, fixtureNumber: match.fixtureNumber, promise: run };
  return run;
}

