import { spawn } from "node:child_process";
import { resolve } from "node:path";

const processes = [
  spawn(process.execPath, ["api/server.mjs"], { stdio: "inherit" }),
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
  child.on("error", (error) => {
    console.error("Could not start a Krikbuzz development process:", error);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!shuttingDown) stop(code ?? 1);
  });
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
