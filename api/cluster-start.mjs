import cluster from "node:cluster";
import { createApiServer } from "./server.mjs";

const port = Number(process.env.PORT || process.env.API_PORT || 3001);
const host = process.env.API_HOST || "0.0.0.0";
const hasRedis = Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim());

if (!hasRedis) {
  process.on("uncaughtException", (err) => console.error("Uncaught exception:", err));
  process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));
  const api = createApiServer({ port, host, startSimulator: true, instanceId: "single" });
  const address = await api.listen();
  console.log(`Krikbuzz Live listening on http://${address.address}:${address.port} (single process)`);
  process.once("SIGINT", () => void api.close().then(() => process.exit(0)));
  process.once("SIGTERM", () => void api.close().then(() => process.exit(0)));
} else if (cluster.isPrimary) {
  const roles = new Map();
  let shuttingDown = false;

  const spawnWorker = (workerId, startSimulator) => {
    const worker = cluster.fork({
      WORKER_ID: String(workerId),
      INSTANCE_ID: `worker-${workerId}`,
      START_SIMULATOR: startSimulator ? "true" : "false",
      API_HOST: host,
      PORT: String(port),
    });
    roles.set(worker.id, { workerId, startSimulator });
  };

  spawnWorker(1, true);
  spawnWorker(2, false);

  cluster.on("exit", (worker, code, signal) => {
    const role = roles.get(worker.id);
    roles.delete(worker.id);
    if (!shuttingDown && role) {
      console.warn(`Worker ${role.workerId} exited (${signal || code}); respawning...`);
      spawnWorker(role.workerId, role.startSimulator);
    }
  });

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const worker of Object.values(cluster.workers ?? {})) {
      worker?.kill("SIGTERM");
    }
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} else {
  process.on("uncaughtException", (err) => console.error("Worker uncaught exception:", err));
  process.on("unhandledRejection", (reason) => console.error("Worker unhandled rejection:", reason));
  const api = createApiServer({
    port,
    host,
    startSimulator: process.env.START_SIMULATOR !== "false",
    instanceId: process.env.INSTANCE_ID || `worker-${process.env.WORKER_ID || cluster.worker?.id}`,
  });
  const address = await api.listen();
  console.log(`Krikbuzz worker ${process.env.INSTANCE_ID} listening on http://${address.address}:${address.port}`);
  process.once("SIGINT", () => void api.close().then(() => process.exit(0)));
  process.once("SIGTERM", () => void api.close().then(() => process.exit(0)));
}
