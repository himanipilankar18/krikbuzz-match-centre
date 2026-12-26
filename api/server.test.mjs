import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import WebSocket from "ws";
import { createApiServer } from "./server.mjs";

let directory;
let api;
let baseUrl;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "krikbuzz-api-"));
  api = createApiServer({
    dataPath: join(directory, "state.json"),
    host: "127.0.0.1",
    port: 0,
    authSecret: "test-secret",
    simulatorIntervalMs: 25,
    startSimulator: false,
  });
  const address = await api.listen();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await api.close();
  rmSync(directory, { recursive: true, force: true });
});

async function signUp() {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "fan@example.com", password: "good-password", name: "A Fan" }),
  });
  return { response, body: await response.json() };
}

test("exposes health and persists ordered balls before returning them", async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.deepEqual(await health.json(), { status: "ok" });

  const first = api.generateBall();
  const second = api.generateBall();
  assert.equal(second.seq, first.seq + 1);

  const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
  const { balls } = await response.json();
  assert.deepEqual(balls.map((ball) => ball.seq), [first.seq, second.seq]);

  const restarted = createApiServer({
    dataPath: join(directory, "state.json"),
    host: "127.0.0.1",
    port: 0,
    authSecret: "test-secret",
    startSimulator: false,
  });
  assert.equal(restarted.state.match.sequence, second.seq);
  await restarted.close();
});

test("requires auth and enforces one prediction plus chat moderation and rate limits", async () => {
  const unauthorized = await fetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "Go Mariners" }),
  });
  assert.equal(unauthorized.status, 401);

  const { response, body } = await signUp();
  assert.equal(response.status, 201);
  const headers = { authorization: `Bearer ${body.token}`, "content-type": "application/json" };

  const pick = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
  });
  assert.equal(pick.status, 201);
  const duplicate = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
  });
  assert.equal(duplicate.status, 409);

  const abusive = await fetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ text: "You are an idiot" }),
  });
  assert.equal(abusive.status, 422);
  for (let index = 0; index < 5; index += 1) {
    const sent = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: `Cheer ${index}` }),
    });
    assert.equal(sent.status, 201);
  }
  const limited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ text: "One more cheer" }),
  });
  assert.equal(limited.status, 429);
});

test("keeps admin-only simulation on the server", async () => {
  const adminApi = createApiServer({
    dataPath: join(directory, "admin-state.json"),
    host: "127.0.0.1",
    port: 0,
    authSecret: "test-secret",
    adminEmail: "admin@example.com",
    adminPassword: "admin-password",
    startSimulator: false,
  });
  const address = await adminApi.listen();
  const adminBase = `http://127.0.0.1:${address.port}`;
  const login = await fetch(`${adminBase}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "admin@example.com", password: "admin-password" }),
  });
  const admin = await login.json();
  const simulated = await fetch(`${adminBase}/api/matches/demo/simulate`, {
    method: "POST",
    headers: { authorization: `Bearer ${admin.token}` },
  });
  assert.equal(simulated.status, 200);

  const fan = await fetch(`${adminBase}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "fan@example.com", password: "good-password", name: "A Fan" }),
  });
  const fanSession = await fan.json();
  const forbidden = await fetch(`${adminBase}/api/matches/demo/simulate`, {
    method: "POST",
    headers: { authorization: `Bearer ${fanSession.token}` },
  });
  assert.equal(forbidden.status, 403);
  await adminApi.close();
});

test("replays missed ball events over the WebSocket in sequence order", async () => {
  const first = api.generateBall();
  const second = api.generateBall();
  const address = api.server.address();
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=demo&since=${first.seq}`);
  const received = await new Promise((resolve, reject) => {
    const balls = [];
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for replay")), 1000);
    socket.on("message", (data) => {
      const event = JSON.parse(data.toString());
      if (event.type !== "ball") return;
      balls.push(event);
      if (balls.length === 1) {
        clearTimeout(timeout);
        resolve(balls);
      }
    });
    socket.on("error", reject);
  });
  assert.equal(received[0].seq, second.seq);
  socket.close();
});
