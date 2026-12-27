import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { createMatchDb } from "./db.mjs";
import { createRedisPubSub } from "./redis-pubsub.mjs";
import {
  answerMatchQuestion,
  generateBallCommentary,
  generateInningsHighlights,
  generateMatchCatchupSummary,
  isAiConfigured,
  loadDotEnv,
  moderateChatMessage,
} from "./ai.mjs";

loadDotEnv();

const teams = [
  { name: "Mumbai Mariners", short: "MM", tone: "mint" },
  { name: "Delhi Dynamos", short: "DD", tone: "cyan" },
];
const names = [
  ["Sanjay Iyer", "Arjun Rao", "Ishaan Kulkarni", "Neil D'Souza", "Rohan Patil", "Dev Malhotra", "Kunal Sen", "Aarav Bhat", "Manav Desai", "Jay Shah", "Om Prakash"],
  ["Ayaan Mehta", "Rehan Kapoor", "Vivaan Sethi", "Kabir Anand", "Yash Bedi", "Ritvik Jain", "Nikhil Bose", "Samar Gill", "Aadi Khanna", "Rishi Paul", "Veer Nair"],
];
const bowlers = ["Kabir Khan", "Zoya Sethi", "Mihir Joshi", "Tara Bose", "Irfan Mir"];
const buckets = ["0-5", "6-10", "11+"];
const maxBodyBytes = 16 * 1024;
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function findStaticDir() {
  for (const candidate of ["dist/client", "dist"]) {
    const full = resolve(process.cwd(), candidate);
    if (existsSync(join(full, "index.html"))) return full;
  }
  return null;
}

function makeScoreboard(innings = 1, battingIndex = 0, target = null, runs = 0, wickets = 0, legalBalls = 0) {
  const battingTeam = teams[battingIndex];
  const bowlingTeam = teams[1 - battingIndex];
  return {
    fixture: "Harbour Lights T20 · Final",
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    runRate: legalBalls === 0 ? 0 : (runs * 6) / legalBalls,
    target,
    requiredRate: target === null ? null : legalBalls >= 120 ? null : (Math.max(0, target - runs) * 6) / (120 - legalBalls),
    lastOverRuns: null,
  };
}

function makeBatter(name, striker = false) {
  return { name, role: "right-hand bat", runs: 0, balls: 0, fours: 0, sixes: 0, out: false, striker };
}

function initialState() {
  const scoreboard = makeScoreboard();
  return {
    users: [],
    match: {
      id: "demo",
      sequence: 0,
      scoreboard,
      batters: [makeBatter(names[0][0], true), makeBatter(names[0][1])],
      battingCard: [],
      bowlingCard: [],
      fallOfWickets: [],
      overSummaries: [],
      bowler: { name: bowlers[0], overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 },
      balls: [],
      chat: [],
      predictions: [],
      overRuns: 0,
      overWickets: 0,
      nextBatter: 2,
      deliveryCount: 0,
      inningsRuns: [],
      battingIndex: 0,
      fixtureNumber: 1,
      randomState: 88421,
      predictionOpen: true,
      predictionTarget: 1,
      predictionCounts: [0, 0, 0],
      connectedClients: 0,
    },
  };
}

function makeToken(user, secret) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, role: user.role, iat: now, exp: now + 7 * 24 * 60 * 60 })}`;
  const signature = createHmac("sha256", secret).update(content).digest("base64url");
  return `${content}.${signature}`;
}

function readToken(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const content = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(content).digest();
  let actual;
  try {
    actual = Buffer.from(parts[2], "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload.exp > Date.now() / 1000 ? payload : null;
  } catch {
    return null;
  }
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

function createBatterPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function ballBucket(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

function scorePrediction(bucket, runs) {
  const chosen = buckets.indexOf(bucket);
  const actual = buckets.indexOf(ballBucket(runs));
  if (chosen < 0) return 0;
  return chosen === actual ? 10 : Math.abs(chosen - actual) === 1 ? 3 : 0;
}

function predictionCloseDelay(match, intervalMs) {
  const legalBalls = match.scoreboard.legalBalls;
  const ballsToLock = legalBalls % 6 === 0 ? 1 : 6 - (legalBalls % 6);
  return Math.max(1, ballsToLock) * intervalMs;
}

function templateCommentary(ball) {
  if (ball.wicket) return `${ball.dismissal}. ${ball.batter} has to go.`;
  if (ball.kind === "six") return "Right out of the middle! The crowd comes alive.";
  if (ball.kind === "four") return "Pierces the infield and races away to the rope.";
  if (ball.kind === "wide") return "Too wide to reach. Extra run and another ball to come.";
  if (ball.kind === "no-ball") return "Overstepped. A free hit is on the cards.";
  if (ball.kind === "bye" || ball.kind === "leg-bye") return "They sneak an extra through the keeper's end.";
  if (ball.kind === "dot") return "Good length, good fielding. No run there.";
  return ball.runsBat === 1 ? "Nudged into the open space for a comfortable single." : `They come back for ${ball.runsBat}. Smart running between the wickets.`;
}

function nextRandom(match) {
  match.randomState = (match.randomState * 48271) % 2147483647;
  return match.randomState / 2147483647;
}

function makeKind({ runsBat, extraType, wicket }) {
  if (wicket) return "wicket";
  if (extraType === "wide" || extraType === "no-ball" || extraType === "bye" || extraType === "leg-bye") return extraType;
  if (runsBat === 4) return "four";
  if (runsBat === 6) return "six";
  return runsBat === 0 ? "dot" : "run";
}

function leaderboard(state) {
  return state.users
    .map((user) => ({
      id: user.id,
      name: user.name,
      points: user.points ?? 0,
      correctCount: user.correctCount ?? 0,
      initials: user.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(),
      isCurrentUser: false,
    }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .slice(0, 10)
    .map((row, index) => ({ ...row, previousRank: index + 1, rank: index + 1, tone: (index % 6) + 1 }));
}

function httpError(status, message, details = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, details);
  return error;
}

export function createApiServer({
  dataPath = process.env.KRIKBUZZ_DATA_FILE ?? resolve(process.cwd(), "data", "krikbuzz.db"),
  port = Number(process.env.PORT ?? process.env.API_PORT ?? 3001),
  host = process.env.API_HOST ?? "127.0.0.1",
  authSecret = process.env.AUTH_SECRET ?? "local-development-only-change-me",
  adminEmail = process.env.ADMIN_EMAIL,
  adminPassword = process.env.ADMIN_PASSWORD,
  demoPassword = process.env.DEMO_PASSWORD,
  simulatorIntervalMs = 2500,
  startSimulator = process.env.START_SIMULATOR !== "false",
  redisUrl = process.env.REDIS_URL,
  instanceId = process.env.INSTANCE_ID ?? process.env.WORKER_ID ?? randomBytes(4).toString("hex"),
} = {}) {
  if (process.env.NODE_ENV === "production" && authSecret === "local-development-only-change-me") {
    throw new Error("AUTH_SECRET must be configured outside local development.");
  }
  const db = createMatchDb(dataPath);
  const base = initialState();
  const savedMatch = db.loadMatchState();
  const state = {
    users: db.loadUsers(),
    match: {
      ...base.match,
      ...(savedMatch ?? {}),
      balls: db.getRecentBalls(300),
      chat: db.loadRecentChat(100),
      predictions: db.loadPredictions(),
    },
  };
  state.match.connectedClients = 0;
  state.match.fallOfWickets ??= [];
  state.match.overSummaries ??= [];
  const sockets = new Set();
  const dbEpoch = db.getEpoch();
  let timer;
  let heartbeatTimer;
  let lastBallAt = Date.now();
  const staticDir = findStaticDir();
  const persistMatch = () => db.saveMatchState(state.match);
  const localBroadcast = (event) => {
    const payload = JSON.stringify(event);
    for (const client of sockets) {
      if (client.readyState !== 1) continue;
      if (client.bufferedAmount > 64 * 1024) {
        sockets.delete(client);
        state.match.connectedClients = Math.max(0, state.match.connectedClients - 1);
        client.terminate();
        continue;
      }
      client.send(payload);
    }
  };
  const pubsub = redisUrl
    ? createRedisPubSub({
        redisUrl,
        channel: "krikbuzz:match:demo",
        onMessage: (envelope) => {
          if (!envelope || envelope.instanceId === instanceId || !envelope.event) return;
          const event = envelope.event;
          if (typeof event.seq === "number" && event.seq > state.match.sequence) {
            state.match.sequence = event.seq;
          }
          if (event.type === "ball" && event.scoreboard) {
            lastBallAt = Date.now();
            state.match.scoreboard = event.scoreboard;
            if (event.batterStats) state.match.batters = event.batterStats;
            if (event.bowlerStats) state.match.bowler = event.bowlerStats;
            if (event.scorecardBatters) state.match.battingCard = event.scorecardBatters;
            if (event.scorecardBowlers) state.match.bowlingCard = event.scorecardBowlers;
            if (event.fallOfWickets) state.match.fallOfWickets = event.fallOfWickets;
            if (!state.match.balls.some((b) => b.seq === event.seq)) {
              state.match.balls.push(event);
              state.match.balls = state.match.balls.slice(-300);
            }
          } else if (event.type === "commentary") {
            const targetBall = state.match.balls.find((b) => b.seq === event.ballSeq);
            if (targetBall) {
              targetBall.commentary = event.text;
              targetBall.source = event.source;
            }
          } else if (event.type === "match_reset" && event.scoreboard) {
            state.match.scoreboard = event.scoreboard;
          }
          localBroadcast(event);
        },
      })
    : null;
  const broadcast = (event) => {
    localBroadcast(event);
    pubsub?.publish({ instanceId, event });
  };

  if (adminEmail && adminPassword && !state.users.some((user) => user.email === adminEmail.toLowerCase())) {
    const adminUser = {
      id: randomBytes(12).toString("hex"),
      email: adminEmail.toLowerCase(),
      name: "Match Admin",
      role: "admin",
      passwordHash: createBatterPassword(adminPassword),
      points: 0,
      correctCount: 0,
    };
    state.users.push(adminUser);
    db.insertUser(adminUser);
  }
  if (demoPassword && !state.users.some((user) => user.email === "demo@krikbuzz.app")) {
    const demoUser = {
      id: randomBytes(12).toString("hex"),
      email: "demo@krikbuzz.app",
      name: "Demo Fan",
      role: "fan",
      passwordHash: createBatterPassword(demoPassword),
      points: 0,
      correctCount: 0,
    };
    state.users.push(demoUser);
    db.insertUser(demoUser);
  }

  function currentUser(request) {
    const header = request.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? readToken(header.slice(7), authSecret) : null;
    if (!token) return null;
    const user = state.users.find((item) => item.id === token.sub);
    return user ?? null;
  }

  function requireUser(request) {
    const user = currentUser(request);
    if (!user) throw httpError(401, "Sign in to continue.");
    return user;
  }

  async function readJson(request) {
    let size = 0;
    const chunks = [];
    for await (const chunk of request) {
      size += chunk.length;
      if (size > maxBodyBytes) throw httpError(413, "Request body is too large.");
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw httpError(400, "Request body must be valid JSON.");
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw httpError(400, "Request body must be a JSON object.");
    return body;
  }

  function send(response, status, body, extraHeaders = {}) {
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    });
    response.end(JSON.stringify(body));
  }

  function getMatch(matchId) {
    if (matchId !== "demo") throw httpError(404, "Match not found.");
    return state.match;
  }

  function getPredictionCounts(match) {
    return [...match.predictionCounts];
  }

  function updatePlayerStats(ball, match) {
    const current = match.batters.find((batter) => batter.striker) ?? match.batters[0];
    if (!current) return;
    const batterOut = ball.wicket;
    const other = match.batters.find((batter) => batter.name !== current.name);
    const runsForStrike = ball.runsBat + (ball.extraType === "bye" || ball.extraType === "leg-bye" ? ball.extraRuns : 0);
    const oddRuns = runsForStrike % 2 === 1;
    const newBatters = match.batters.map((batter) => {
      if (batter.name !== current.name) return { ...batter, striker: !batterOut && !batter.out && oddRuns };
      return {
        ...batter,
        runs: batter.runs + ball.runsBat,
        balls: batter.balls + (ball.legal ? 1 : 0),
        fours: batter.fours + (ball.runsBat === 4 ? 1 : 0),
        sixes: batter.sixes + (ball.runsBat === 6 ? 1 : 0),
        out: batterOut,
        striker: !batterOut && !oddRuns,
      };
    });
    if (batterOut && match.nextBatter < names[match.battingIndex].length) {
      const next = makeBatter(names[match.battingIndex][match.nextBatter], !oddRuns);
      match.nextBatter += 1;
      match.battingCard.push({ ...newBatters.find((batter) => batter.name === current.name), striker: false });
      const updatedOther = newBatters.find((batter) => batter.name === other?.name);
      match.batters = updatedOther ? [next, { ...updatedOther, striker: oddRuns }] : [next];
    } else {
      match.batters = newBatters;
    }
    const cardByName = new Map(match.battingCard.map((batter) => [batter.name, batter]));
    for (const batter of match.batters) cardByName.set(batter.name, { ...batter });
    match.battingCard = [...cardByName.values()];
    const bowlerName = bowlers[Math.floor((ball.over - 1) / 4) % bowlers.length];
    const previous = match.bowlingCard.find((row) => row.name === bowlerName);
    const legalBalls = (previous?.legalBalls ?? 0) + (ball.legal ? 1 : 0);
    const conceded = ball.extraType === "bye" || ball.extraType === "leg-bye" ? ball.runsBat : ball.runsBat + ball.extraRuns;
    const currentBowler = {
      name: bowlerName,
      legalBalls,
      overs: Number(`${Math.floor(legalBalls / 6)}.${legalBalls % 6}`),
      maidens: previous?.maidens ?? 0,
      runs: (previous?.runs ?? 0) + conceded,
      wickets: (previous?.wickets ?? 0) + (ball.wicket && ball.dismissal !== "run out" ? 1 : 0),
    };
    match.bowler = currentBowler;
    match.bowlingCard = [...match.bowlingCard.filter((row) => row.name !== bowlerName), currentBowler];
    ball.batterStats = match.batters.map((batter) => ({ ...batter }));
    ball.bowlerStats = { ...currentBowler };
    ball.scorecardBatters = match.battingCard.map((batter) => ({ ...batter }));
    ball.scorecardBowlers = match.bowlingCard.map((bowler) => ({ ...bowler }));
  }

  function startNextInnings(match) {
    if (match.scoreboard.innings === 1) {
      match.inningsRuns[0] = match.scoreboard.runs;
      match.battingIndex = 1 - match.battingIndex;
      match.scoreboard = makeScoreboard(2, match.battingIndex, match.inningsRuns[0] + 1);
    } else {
      match.fixtureNumber += 1;
      match.battingIndex = 1 - match.battingIndex;
      match.inningsRuns = [];
      match.overSummaries = [];
      match.scoreboard = makeScoreboard(1, match.battingIndex);
      match.scoreboard.fixture = `Harbour Lights T20 · ${match.fixtureNumber === 2 ? "Night Match" : `Match ${match.fixtureNumber}`}`;
    }
    match.batters = [makeBatter(names[match.battingIndex][0], true), makeBatter(names[match.battingIndex][1])];
    match.battingCard = [];
    match.bowlingCard = [];
    match.fallOfWickets = [];
    match.bowler = { name: bowlers[0], overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 };
    match.overRuns = 0;
    match.overWickets = 0;
    match.nextBatter = 2;
    match.deliveryCount = 0;
    match.predictionOpen = true;
    match.predictionTarget = 1;
    match.predictionCounts = [0, 0, 0];
    return [
      { type: "match_reset", seq: match.sequence, scoreboard: match.scoreboard },
      { type: "prediction_open", seq: match.sequence, over: 1, closesAt: Date.now() + simulatorIntervalMs },
    ];
  }

  function lockPrediction(match, over) {
    if (!match.predictionOpen || match.predictionTarget !== over) return null;
    match.predictionOpen = false;
    return { type: "prediction_locked", seq: match.sequence, over };
  }

  function scoreOverPredictions(match, over, runs) {
    const events = [];
    let updatedLeaderboard = false;
    for (const prediction of match.predictions) {
      if (prediction.fixtureNumber !== match.fixtureNumber || prediction.innings !== match.scoreboard.innings || prediction.over !== over || prediction.scoredAt) continue;
      const points = scorePrediction(prediction.bucket, runs);
      prediction.points = points;
      prediction.scoredAt = Date.now();
      db.scorePrediction(prediction);
      const user = state.users.find((item) => item.id === prediction.userId);
      if (user) {
        user.points = (user.points ?? 0) + points;
        user.correctCount = (user.correctCount ?? 0) + (points === 10 ? 1 : 0);
        db.updateUserScore(user);
        updatedLeaderboard = true;
      }
      events.push({ type: "prediction_result", seq: match.sequence, over, actualRuns: runs, points, bucket: prediction.bucket, userId: prediction.userId });
    }
    if (updatedLeaderboard) events.push({ type: "leaderboard", seq: match.sequence, rows: leaderboard(state) });
    return events;
  }

  function openPrediction(match, over) {
    match.predictionTarget = over + 1;
    match.predictionOpen = over < 20;
    match.predictionCounts = [0, 0, 0];
    return match.predictionOpen
      ? [{ type: "prediction_open", seq: match.sequence, over: match.predictionTarget, closesAt: Date.now() + simulatorIntervalMs * 6 }]
      : [];
  }

  function generateBall() {
    const match = state.match;
    const oldScoreboard = match.scoreboard;
    const over = Math.floor(oldScoreboard.legalBalls / 6) + 1;
    const beforeBall = [];
    if (oldScoreboard.legalBalls % 6 === 0) {
      const locked = lockPrediction(match, over);
      if (locked) beforeBall.push(locked);
      if (match.predictionTarget === over) beforeBall.push(...openPrediction(match, over));
    }
    match.deliveryCount += 1;
    const roll = nextRandom(match);
    let runsBat = 0;
    let extraType = "none";
    let extraRuns = 0;
    let legal = true;
    let wicket = false;
    let dismissal;
    if (roll < 0.035) {
      extraType = "wide";
      extraRuns = 1;
      legal = false;
    } else if (roll < 0.055) {
      extraType = "no-ball";
      extraRuns = 1;
      legal = false;
    } else if (roll < 0.095 && oldScoreboard.wickets < 9) {
      wicket = true;
      dismissal = roll < 0.075 ? "run out" : "caught in the deep";
    } else if (roll < 0.16) {
      extraType = roll < 0.12 ? "bye" : "leg-bye";
      extraRuns = 1;
    } else if (roll < 0.28) {
      runsBat = 4;
    } else if (roll < 0.34) {
      runsBat = 6;
    } else if (roll < 0.52) {
      runsBat = 2;
    } else if (roll < 0.76) {
      runsBat = 1;
    } else if (roll < 0.8) {
      runsBat = 3;
    }
    const runs = oldScoreboard.runs + runsBat + extraRuns;
    const legalBalls = oldScoreboard.legalBalls + (legal ? 1 : 0);
    const scoreboard = {
      ...oldScoreboard,
      runs,
      wickets: oldScoreboard.wickets + (wicket ? 1 : 0),
      legalBalls,
      runRate: legalBalls === 0 ? 0 : (runs * 6) / legalBalls,
      requiredRate: oldScoreboard.target === null || legalBalls >= 120 ? null : (Math.max(0, oldScoreboard.target - runs) * 6) / (120 - legalBalls),
      lastOverRuns: match.overRuns + runsBat + extraRuns,
    };
    const batter = match.batters.find((item) => item.striker) ?? match.batters[0];
    const bowler = bowlers[Math.floor((over - 1) / 4) % bowlers.length];
    const ball = {
      type: "ball",
      seq: match.sequence + 1,
      innings: scoreboard.innings,
      over,
      ballInOver: (oldScoreboard.legalBalls % 6) + 1,
      legal,
      batter: batter?.name ?? names[match.battingIndex][0],
      bowler,
      runsBat,
      extraType,
      extraRuns,
      wicket,
      ...(dismissal ? { dismissal } : {}),
      kind: makeKind({ runsBat, extraType, wicket }),
      scoreboard,
      source: "template",
    };
    ball.commentary = templateCommentary(ball);
    match.sequence = ball.seq;
    match.scoreboard = scoreboard;
    match.overRuns += runsBat + extraRuns;
    if (wicket) match.overWickets += 1;
    updatePlayerStats(ball, match);
    if (wicket) {
      match.fallOfWickets.push({
        wicket: scoreboard.wickets,
        batter: ball.batter,
        runs: scoreboard.runs,
        overs: `${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6}`,
      });
    }
    ball.fallOfWickets = match.fallOfWickets.map((fall) => ({ ...fall }));
    match.balls.push(ball);
    match.balls = match.balls.slice(-300);
    const afterBall = [];
    if (legalBalls > 0 && legalBalls % 6 === 0) {
      match.overSummaries.push({ innings: scoreboard.innings, over, runs: match.overRuns, wickets: match.overWickets });
      afterBall.push({ type: "over_end", seq: ball.seq, innings: scoreboard.innings, over, runs: match.overRuns, wickets: match.overWickets });
      afterBall.push(...scoreOverPredictions(match, over, match.overRuns));
      match.overRuns = 0;
      match.overWickets = 0;
    }
    db.insertBall(ball, match.fixtureNumber);
    persistMatch();
    lastBallAt = Date.now();
    for (const event of beforeBall) broadcast(event);
    broadcast(ball);
    for (const event of afterBall) broadcast(event);
    if (isAiConfigured()) {
      void generateBallCommentary(ball).then((aiText) => {
        if (!aiText) return;
        ball.commentary = aiText;
        ball.source = "ai";
        db.updateBall(ball);
        broadcast({ type: "commentary", seq: match.sequence, ballSeq: ball.seq, text: aiText, source: "ai" });
      });
    }
    const inningsEnded = legalBalls >= 120 || scoreboard.wickets >= 10 || (scoreboard.target !== null && scoreboard.runs >= scoreboard.target);
    if (inningsEnded) {
      const result = scoreboard.innings === 1
        ? `${scoreboard.battingTeam.name} finish on ${scoreboard.runs}/${scoreboard.wickets}.`
        : scoreboard.runs >= (scoreboard.target ?? Infinity)
          ? `${scoreboard.battingTeam.name} win the final!`
          : `${scoreboard.bowlingTeam.name} win the final!`;
      const summarySnapshot = {
        battingCard: match.battingCard.map((item) => ({ ...item })),
        bowlingCard: match.bowlingCard.map((item) => ({ ...item })),
      };
      afterBall.push({
        type: "innings_end",
        seq: ball.seq,
        innings: scoreboard.innings,
        scoreboard,
        highlights: [`${scoreboard.battingTeam.short}: ${scoreboard.runs}/${scoreboard.wickets}`, `${Math.floor(legalBalls / 6)}.${legalBalls % 6} overs completed`, result],
        result,
      });
      afterBall.push(...startNextInnings(match));
      persistMatch();
      for (const event of afterBall.slice(afterBall.findIndex((event) => event.type === "innings_end"))) broadcast(event);
      if (isAiConfigured()) {
        void generateInningsHighlights(summarySnapshot, scoreboard, result).then((highlights) => {
          broadcast({
            type: "innings_end",
            seq: match.sequence,
            innings: scoreboard.innings,
            scoreboard,
            highlights,
            result,
          });
        });
      }
    }
    return ball;
  }

  async function sendChatMessage(user, match, text) {
    const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned.length > 200) throw httpError(400, "Message must be between 1 and 200 characters.");
    const moderation = await moderateChatMessage(cleaned);
    if (!moderation.allowed) {
      throw httpError(422, moderation.reason ?? "That message was blocked. Keep it friendly.");
    }
    const now = Date.now();
    const recent = db.getRecentUserChatTimes(user.id, now - 10_000);
    if (recent.length >= 5) {
      throw httpError(429, "You are sending messages too quickly.", {
        retryAfter: Math.max(1, Math.ceil(((recent[0] ?? now) + 10_000 - now) / 1000)),
      });
    }
    const message = {
      id: randomBytes(12).toString("hex"),
      name: user.name,
      initials: user.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(),
      tone: (state.users.findIndex((item) => item.id === user.id) % 6) + 1,
      text: cleaned,
      at: now,
      mine: false,
      userId: user.id,
    };
    match.chat.push(message);
    match.chat = match.chat.slice(-100);
    db.insertChat(message);
    broadcast({ type: "chat", seq: match.sequence, message });
    return message;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    try {
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "access-control-allow-origin": request.headers.origin ?? "*",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "GET, POST, OPTIONS",
        });
        response.end();
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/health") {
        send(response, 200, { status: "ok" });
        return;
      }
      if (request.method === "GET" && url.pathname === "/healthz") {
        const lastBallAgeMs = Date.now() - lastBallAt;
        const healthy = lastBallAgeMs < 15_000;
        send(response, healthy ? 200 : 503, { status: healthy ? "ok" : "stale", lastBallAgeMs });
        return;
      }
      if (request.method === "GET" && url.pathname === "/status") {
        send(response, 200, {
          workerId: instanceId,
          lastBallAgeMs: Date.now() - lastBallAt,
          redisConnected: pubsub ? pubsub.isConnected() : false,
          aiAvailable: isAiConfigured(),
          clients: sockets.size,
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/auth/signup") {
        const body = await readJson(request);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128 || name.length < 2 || name.length > 60) {
          throw httpError(400, "Provide a valid email, a password of 8 to 128 characters, and a name.");
        }
        if (state.users.some((user) => user.email === email)) throw httpError(409, "An account already exists for this email.");
        const user = {
          id: randomBytes(12).toString("hex"),
          email,
          name,
          role: "fan",
          passwordHash: createBatterPassword(password),
          points: 0,
          correctCount: 0,
        };
        state.users.push(user);
        db.insertUser(user);
        broadcast({ type: "leaderboard", seq: state.match.sequence, rows: leaderboard(state) });
        send(response, 201, { token: makeToken(user, authSecret), user: publicUser(user) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/auth/login") {
        const body = await readJson(request);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const user = state.users.find((item) => item.email === email);
        if (!user || password.length > 128 || !verifyPassword(password, user.passwordHash)) throw httpError(401, "Email or password is incorrect.");
        send(response, 200, { token: makeToken(user, authSecret), user: publicUser(user) });
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/matches") {
        send(response, 200, [{ id: state.match.id, title: state.match.scoreboard.fixture, status: "live" }]);
        return;
      }

      const matchRoute = url.pathname.match(/^\/api\/matches\/([^/]+)(?:\/(.*))?$/);
      if (!matchRoute) {
        if (
        request.method === "GET" &&
        url.pathname !== "/api" &&
        !url.pathname.startsWith("/api/") &&
        url.pathname !== "/ws" &&
        !url.pathname.startsWith("/ws/") &&
        staticDir
      ) {
        const safePath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
        const candidate = resolve(staticDir, safePath);
        const insideStatic = candidate === staticDir || candidate.startsWith(`${staticDir}${process.platform === "win32" ? "\\" : "/"}`);
        const filePath = insideStatic && existsSync(candidate) && statSync(candidate).isFile()
          ? candidate
          : join(staticDir, "index.html");
        const contentType = mimeTypes[extname(filePath)] ?? "application/octet-stream";
        response.writeHead(200, { "content-type": contentType });
        response.end(readFileSync(filePath));
        return;
      }
      send(response, 404, { error: "Not found." });
        return;
      }
      const match = getMatch(matchRoute[1]);
      const action = matchRoute[2] ?? "";
      if (request.method === "GET" && action === "") {
        send(response, 200, {
          id: match.id,
          title: match.scoreboard.fixture,
          status: "live",
          seq: match.sequence,
          scoreboard: match.scoreboard,
          batters: match.batters,
          bowler: match.bowler,
          battingCard: match.battingCard,
          bowlingCard: match.bowlingCard,
          prediction: { open: match.predictionOpen, over: match.predictionTarget, counts: getPredictionCounts(match) },
          connectedClients: match.connectedClients,
          commentaryMode: isAiConfigured() ? "ai" : "template",
        });
        return;
      }
      if (request.method === "GET" && action === "balls") {
        const since = Number(url.searchParams.get("since") ?? "0");
        if (!Number.isSafeInteger(since) || since < 0) throw httpError(400, "since must be a non-negative sequence number.");
        send(response, 200, { balls: db.getBallsSince(since) });
        return;
      }
      if (request.method === "GET" && action === "leaderboard") {
        send(response, 200, { rows: leaderboard(state) });
        return;
      }
      if (request.method === "GET" && action === "summary") {
        const catchup = await generateMatchCatchupSummary(match);
        send(response, 200, { seq: match.sequence, ...catchup });
        return;
      }
      if (request.method === "POST" && action === "predictions") {
        const user = requireUser(request);
        const body = await readJson(request);
        if (!Number.isInteger(body.innings) || !Number.isInteger(body.over) || !buckets.includes(body.bucket)) {
          throw httpError(400, "Provide innings, over, and a bucket of 0-5, 6-10, or 11+.");
        }
        if (body.innings !== match.scoreboard.innings || body.over !== match.predictionTarget || !match.predictionOpen) {
          throw httpError(423, "That over's prediction window is locked.");
        }
        if (match.predictions.some((item) => item.userId === user.id && item.fixtureNumber === match.fixtureNumber && item.innings === body.innings && item.over === body.over)) {
          throw httpError(409, "You already predicted this over.");
        }
        const prediction = { userId: user.id, fixtureNumber: match.fixtureNumber, innings: body.innings, over: body.over, bucket: body.bucket, createdAt: Date.now(), scoredAt: null, points: null };
        db.insertPrediction(prediction);
        match.predictions.push(prediction);
        const index = buckets.indexOf(body.bucket);
        match.predictionCounts[index] += 1;
        persistMatch();
        broadcast({ type: "prediction_counts", seq: match.sequence, counts: getPredictionCounts(match) });
        send(response, 201, { accepted: true });
        return;
      }
      if (request.method === "POST" && action === "chat") {
        const user = requireUser(request);
        const body = await readJson(request);
        if (typeof body.text !== "string") throw httpError(400, "text is required.");
        send(response, 201, { message: await sendChatMessage(user, match, body.text) });
        return;
      }
      if (request.method === "POST" && action === "ask") {
        const body = await readJson(request);
        if (typeof body.question !== "string" || body.question.trim().length < 2 || body.question.length > 140) {
          throw httpError(400, "question must be between 2 and 140 characters.");
        }
        send(response, 200, await answerMatchQuestion(body.question, match));
        return;
      }
      if (request.method === "POST" && action === "simulate") {
        const user = requireUser(request);
        if (user.role !== "admin") throw httpError(403, "Admin access is required.");
        send(response, 200, { ball: generateBall() });
        return;
      }
      if (
        request.method === "GET" &&
        url.pathname !== "/api" &&
        !url.pathname.startsWith("/api/") &&
        url.pathname !== "/ws" &&
        !url.pathname.startsWith("/ws/") &&
        staticDir
      ) {
        const safePath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
        const candidate = resolve(staticDir, safePath);
        const insideStatic = candidate === staticDir || candidate.startsWith(`${staticDir}${process.platform === "win32" ? "\\" : "/"}`);
        const filePath = insideStatic && existsSync(candidate) && statSync(candidate).isFile()
          ? candidate
          : join(staticDir, "index.html");
        const contentType = mimeTypes[extname(filePath)] ?? "application/octet-stream";
        response.writeHead(200, { "content-type": contentType });
        response.end(readFileSync(filePath));
        return;
      }
      send(response, 404, { error: "Not found." });
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status === 500) console.error("Krikbuzz API request failed:", error);
      send(response, status, { error: status === 500 ? "The server could not complete the request." : error.message }, {
        ...(status === 429 && Number.isInteger(error.retryAfter) ? { "retry-after": String(error.retryAfter) } : {}),
      });
    }
  });

  const websocketServer = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    if (url.pathname !== "/ws" || url.searchParams.get("matchId") !== "demo") {
      socket.destroy();
      return;
    }
    const origin = request.headers.origin;
    if (origin) {
      let originHost;
      try {
        originHost = new URL(origin).host;
      } catch {
        socket.destroy();
        return;
      }
      if (originHost !== request.headers.host) {
        socket.destroy();
        return;
      }
    }
    websocketServer.handleUpgrade(request, socket, head, (client) => {
      const since = Number(url.searchParams.get("since") ?? "0");
      if (!Number.isSafeInteger(since) || since < 0) {
        client.close(1008, "Invalid sequence number");
        return;
      }
      sockets.add(client);
      client.isAlive = true;
      client.on("pong", () => {
        client.isAlive = true;
      });
      state.match.connectedClients += 1;
      const effectiveSince = since > state.match.sequence ? 0 : since;
      const missed = db.getBallsSince(effectiveSince);
      client.send(JSON.stringify({ type: "sim_status", seq: state.match.sequence, epoch: dbEpoch, state: "catching-up", missedBalls: missed.length }));
      for (const ball of missed) {
        client.send(JSON.stringify(ball));
      }
      if (state.match.predictionOpen) {
        client.send(JSON.stringify({ type: "prediction_open", seq: state.match.sequence, over: state.match.predictionTarget, closesAt: Date.now() + predictionCloseDelay(state.match, simulatorIntervalMs), counts: getPredictionCounts(state.match) }));
      }
      client.send(JSON.stringify({ type: "leaderboard", seq: state.match.sequence, rows: leaderboard(state) }));
      for (const message of state.match.chat.slice(-50)) {
        client.send(JSON.stringify({ type: "chat", seq: state.match.sequence, message }));
      }
      client.send(JSON.stringify({ type: "sim_status", seq: state.match.sequence, epoch: dbEpoch, state: "live" }));
      void generateMatchCatchupSummary(state.match).then((catchup) => {
        if (client.readyState === 1) {
          client.send(JSON.stringify({ type: "match_summary", seq: state.match.sequence, ...catchup }));
        }
      });
      client.on("message", (data) => {
        try {
          const message = JSON.parse(data.toString());
          if (message.type === "resume" && Number.isSafeInteger(message.lastSeq) && message.lastSeq >= 0) {
            for (const ball of db.getBallsSince(message.lastSeq)) {
              client.send(JSON.stringify(ball));
            }
          }
        } catch {
          client.close(1003, "Invalid message");
        }
      });
      client.on("close", () => {
        sockets.delete(client);
        state.match.connectedClients = Math.max(0, state.match.connectedClients - 1);
      });
    });
  });

  heartbeatTimer = setInterval(() => {
    for (const client of sockets) {
      if (client.isAlive === false) {
        sockets.delete(client);
        state.match.connectedClients = Math.max(0, state.match.connectedClients - 1);
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 25_000);
  heartbeatTimer.unref();

  if (startSimulator) {
    timer = setInterval(() => {
      try {
        generateBall();
      } catch (err) {
        console.error("Simulator tick failed:", err);
      }
    }, simulatorIntervalMs);
    timer.unref();
  }

  return {
    server,
    websocketServer,
    state,
    generateBall,
    listen() {
      return new Promise((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.off("error", reject);
          resolveListen(server.address());
        });
      });
    },
    close() {
      if (timer) clearInterval(timer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      pubsub?.close();
      for (const client of sockets) client.close();
      websocketServer.close();
      return new Promise((resolveClose, reject) => {
        if (!server.listening) {
          db.close();
          return resolveClose();
        }
        server.close((error) => {
          db.close();
          return error ? reject(error) : resolveClose();
        });
      });
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception:", err);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
  });
  const api = createApiServer();
  const address = await api.listen();
  console.log(`Krikbuzz API listening on http://${address.address}:${address.port}`);
  process.once("SIGINT", () => void api.close().then(() => process.exit(0)));
  process.once("SIGTERM", () => void api.close().then(() => process.exit(0)));
}
