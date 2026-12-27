import { spawn } from "node:child_process";
import { resolve } from "node:path";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";

const processes = [
  spawn(process.execPath, ["api/server.mjs"], {
    stdio: "inherit",
    env: { ...process.env, API_PORT: "3001", INSTANCE_ID: "api-1", START_SIMULATOR: "true", REDIS_URL: redisUrl },
  }),
  spawn(process.execPath, ["api/server.mjs"], {
    stdio: "inherit",
    env: { ...process.env, API_PORT: "3002", INSTANCE_ID: "api-2", START_SIMULATOR: "false", REDIS_URL: redisUrl },
  }),
  spawn(process.execPath, [resolve("node_modules", "vite", "bin", "vite.js"), "dev"], {
    stdio: "inherit",
    env: { ...process.env, VITE_MATCH_TRANSPORT: "api" },
  }),
];

let shuttingDown = false;
function stop(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of processes) {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
  process.exitCode = code;
}

for (const child of processes) {
  child.on("error", (err) => {
    console.error("Cluster process error:", err);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!shuttingDown) stop(code ?? 1);
  });
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
