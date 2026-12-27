import { createConnection } from "node:net";

function encodeCommand(args) {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg);
    const bytes = Buffer.byteLength(str, "utf8");
    out += `$${bytes}\r\n${str}\r\n`;
  }
  return out;
}

class RespParser {
  constructor(onValue) {
    this.buffer = Buffer.alloc(0);
    this.onValue = onValue;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length > 0) {
      const parsed = this.readValue(0);
      if (!parsed) break;
      this.buffer = this.buffer.subarray(parsed.nextOffset);
      this.onValue(parsed.value);
    }
  }

  readLine(offset) {
    const idx = this.buffer.indexOf("\r\n", offset);
    if (idx === -1) return null;
    return {
      line: this.buffer.subarray(offset, idx).toString("utf8"),
      nextOffset: idx + 2,
    };
  }

  readValue(offset) {
    if (offset >= this.buffer.length) return null;
    const prefix = String.fromCharCode(this.buffer[offset]);

    if (prefix === "+" || prefix === "-" || prefix === ":") {
      const res = this.readLine(offset + 1);
      if (!res) return null;
      return {
        value: prefix === ":" ? Number(res.line) : res.line,
        nextOffset: res.nextOffset,
      };
    }

    if (prefix === "$") {
      const header = this.readLine(offset + 1);
      if (!header) return null;
      const len = Number(header.line);
      if (len === -1) return { value: null, nextOffset: header.nextOffset };
      const end = header.nextOffset + len;
      if (this.buffer.length < end + 2) return null;
      return {
        value: this.buffer.subarray(header.nextOffset, end).toString("utf8"),
        nextOffset: end + 2,
      };
    }

    if (prefix === "*") {
      const header = this.readLine(offset + 1);
      if (!header) return null;
      const count = Number(header.line);
      if (count === -1) return { value: null, nextOffset: header.nextOffset };
      const items = [];
      let cursor = header.nextOffset;
      for (let i = 0; i < count; i += 1) {
        const item = this.readValue(cursor);
        if (!item) return null;
        items.push(item.value);
        cursor = item.nextOffset;
      }
      return { value: items, nextOffset: cursor };
    }

    return null;
  }
}

export function createRedisPubSub({ redisUrl, channel = "krikbuzz:match:demo", onMessage }) {
  const parsed = new URL(redisUrl);
  const host = parsed.hostname || "127.0.0.1";
  const port = Number(parsed.port || 6379);
  const password = parsed.password ? decodeURIComponent(parsed.password) : null;
  const username = parsed.username ? decodeURIComponent(parsed.username) : null;
  const dbIndex = parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0;

  let closed = false;
  let pubSocket = null;
  let subSocket = null;
  let pubReady = false;
  let subReady = false;
  let pubBackoff = 1000;
  let subBackoff = 1000;
  const pendingPub = [];

  function sendAuth(socket) {
    if (password) {
      socket.write(username ? encodeCommand(["AUTH", username, password]) : encodeCommand(["AUTH", password]));
    }
    if (Number.isInteger(dbIndex) && dbIndex > 0) {
      socket.write(encodeCommand(["SELECT", String(dbIndex)]));
    }
  }

  function connectPub() {
    if (closed) return;
    pubReady = false;
    const socket = createConnection({ host, port });
    pubSocket = socket;
    const parser = new RespParser(() => {});

    socket.on("connect", () => {
      sendAuth(socket);
      pubReady = true;
      pubBackoff = 1000;
      while (pendingPub.length > 0) {
        const payload = pendingPub.shift();
        socket.write(encodeCommand(["PUBLISH", channel, payload]));
      }
    });
    socket.on("data", (chunk) => parser.push(chunk));
    socket.on("error", (err) => {
      if (!closed) console.warn(`[redis] pub error: ${err.message}`);
    });
    socket.on("close", () => {
      pubReady = false;
      if (!closed) {
        const delay = pubBackoff;
        pubBackoff = Math.min(pubBackoff * 2, 15_000);
        setTimeout(connectPub, delay).unref();
      }
    });
  }

  function connectSub() {
    if (closed) return;
    const socket = createConnection({ host, port });
    subSocket = socket;
    const parser = new RespParser((value) => {
      if (Array.isArray(value) && value[0] === "message" && value[1] === channel && typeof value[2] === "string") {
        try {
          onMessage(JSON.parse(value[2]));
        } catch {
          // Ignore malformed pub/sub payloads
        }
      }
    });

    socket.on("connect", () => {
      sendAuth(socket);
      socket.write(encodeCommand(["SUBSCRIBE", channel]));
      subReady = true;
      subBackoff = 1000;
    });
    socket.on("data", (chunk) => parser.push(chunk));
    socket.on("error", (err) => {
      if (!closed) console.warn(`[redis] sub error: ${err.message}`);
    });
    socket.on("close", () => {
      subReady = false;
      if (!closed) {
        const delay = subBackoff;
        subBackoff = Math.min(subBackoff * 2, 15_000);
        setTimeout(connectSub, delay).unref();
      }
    });
  }

  connectPub();
  connectSub();

  return {
    publish(data) {
      const payload = JSON.stringify(data);
      if (pubReady && pubSocket && !pubSocket.destroyed) {
        pubSocket.write(encodeCommand(["PUBLISH", channel, payload]));
      } else {
        pendingPub.push(payload);
        if (pendingPub.length > 100) pendingPub.shift();
      }
    },
    isConnected() {
      return pubReady && subReady;
    },
    close() {
      closed = true;
      pubSocket?.destroy();
      subSocket?.destroy();
    },
  };
}
