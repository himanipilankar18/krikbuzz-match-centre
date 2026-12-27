import WebSocket from "ws";

const TARGET_BALLS = 5;
const TIMEOUT_MS = 30_000;

async function getStartingSeq() {
  try {
    const res = await fetch("http://127.0.0.1:3001/api/matches/demo");
    if (!res.ok) return 0;
    const data = await res.json();
    return Number.isSafeInteger(data?.seq) && data.seq >= 0 ? data.seq : 0;
  } catch {
    return 0;
  }
}

function collectBalls(port, since) {
  return new Promise((resolve, reject) => {
    const seqs = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${since}`);

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg?.type === "ball" && Number.isSafeInteger(msg.seq)) {
        seqs.push(msg.seq);
        if (seqs.length >= TARGET_BALLS) {
          ws.close();
          resolve(seqs);
        }
      }
    });

    ws.on("error", (err) => {
      reject(new Error(`Port ${port} WebSocket error: ${err.message}`));
    });

    ws.on("close", () => {
      if (seqs.length < TARGET_BALLS) {
        reject(new Error(`Port ${port} closed before receiving ${TARGET_BALLS} balls`));
      }
    });
  });
}

const timer = setTimeout(() => {
  console.error(`Timed out after ${TIMEOUT_MS / 1000}s`);
  console.log("FAIL");
  process.exit(1);
}, TIMEOUT_MS);
timer.unref();

try {
  const since = await getStartingSeq();
  const [seqs3001, seqs3002] = await Promise.all([
    collectBalls(3001, since),
    collectBalls(3002, since),
  ]);

  console.log(`3001 seqs: ${JSON.stringify(seqs3001)}`);
  console.log(`3002 seqs: ${JSON.stringify(seqs3002)}`);

  const match =
    seqs3001.length === TARGET_BALLS &&
    seqs3002.length === TARGET_BALLS &&
    seqs3001.every((seq, idx) => seq === seqs3002[idx]);

  if (match) {
    console.log("PASS");
    clearTimeout(timer);
    process.exit(0);
  } else {
    console.log("FAIL");
    clearTimeout(timer);
    process.exit(1);
  }
} catch (err) {
  console.error(err.message);
  console.log("FAIL");
  clearTimeout(timer);
  process.exit(1);
}
