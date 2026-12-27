import { createServer } from "node:net";

const host = process.env.REDIS_HOST || "127.0.0.1";
const port = Number(process.env.REDIS_PORT || 6379);

function encodeBulk(str) {
  if (str === null || str === undefined) return "$-1\r\n";
  const buf = Buffer.from(String(str), "utf8");
  return `$${buf.length}\r\n${buf.toString("utf8")}\r\n`;
}

function encodeArray(items) {
  let out = `*${items.length}\r\n`;
  for (const item of items) {
    if (typeof item === "number") {
      out += `:${item}\r\n`;
    } else {
      out += encodeBulk(item);
    }
  }
  return out;
}

class RespCommandParser {
  constructor(onCommand) {
    this.buffer = Buffer.alloc(0);
    this.onCommand = onCommand;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length > 0) {
      const parsed = this.readCommand();
      if (!parsed) break;
      this.buffer = this.buffer.subarray(parsed.nextOffset);
      if (parsed.args.length > 0) this.onCommand(parsed.args);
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

  readCommand() {
    if (this.buffer.length === 0) return null;
    if (this.buffer[0] !== 42 /* '*' */) {
      const lineRes = this.readLine(0);
      if (!lineRes) return null;
      const args = lineRes.line.trim().split(/\s+/).filter(Boolean);
      return { args, nextOffset: lineRes.nextOffset };
    }

    const header = this.readLine(1);
    if (!header) return null;
    const count = Number(header.line);
    if (!Number.isInteger(count) || count < 0) {
      return { args: [], nextOffset: header.nextOffset };
    }

    const args = [];
    let cursor = header.nextOffset;
    for (let i = 0; i < count; i += 1) {
      if (cursor >= this.buffer.length || this.buffer[cursor] !== 36 /* '$' */) return null;
      const lenLine = this.readLine(cursor + 1);
      if (!lenLine) return null;
      const len = Number(lenLine.line);
      if (len === -1) {
        args.push(null);
        cursor = lenLine.nextOffset;
        continue;
      }
      const end = lenLine.nextOffset + len;
      if (this.buffer.length < end + 2) return null;
      args.push(this.buffer.subarray(lenLine.nextOffset, end).toString("utf8"));
      cursor = end + 2;
    }

    return { args, nextOffset: cursor };
  }
}

const channels = new Map();
const socketChannels = new WeakMap();

function getSocketSubs(socket) {
  let subs = socketChannels.get(socket);
  if (!subs) {
    subs = new Set();
    socketChannels.set(socket, subs);
  }
  return subs;
}

function unsubscribeSocket(socket, channel) {
  const subs = getSocketSubs(socket);
  subs.delete(channel);
  const set = channels.get(channel);
  if (set) {
    set.delete(socket);
    if (set.size === 0) channels.delete(channel);
  }
  return subs.size;
}

function cleanupSocket(socket) {
  const subs = socketChannels.get(socket);
  if (!subs) return;
  for (const ch of subs) {
    const set = channels.get(ch);
    if (set) {
      set.delete(socket);
      if (set.size === 0) channels.delete(ch);
    }
  }
  subs.clear();
}

const server = createServer((socket) => {
  const parser = new RespCommandParser((args) => {
    const cmd = String(args[0] ?? "").toUpperCase();

    if (cmd === "AUTH" || cmd === "SELECT") {
      socket.write("+OK\r\n");
      return;
    }

    if (cmd === "PING") {
      const subs = getSocketSubs(socket);
      if (subs.size > 0) {
        socket.write(encodeArray(["pong", args[1] ?? ""]));
      } else if (args[1] !== undefined) {
        socket.write(encodeBulk(args[1]));
      } else {
        socket.write("+PONG\r\n");
      }
      return;
    }

    if (cmd === "SUBSCRIBE") {
      const subs = getSocketSubs(socket);
      const targets = args.slice(1);
      for (const ch of targets) {
        if (ch === null) continue;
        subs.add(ch);
        let set = channels.get(ch);
        if (!set) {
          set = new Set();
          channels.set(ch, set);
        }
        set.add(socket);
        socket.write(encodeArray(["subscribe", ch, subs.size]));
      }
      return;
    }

    if (cmd === "UNSUBSCRIBE") {
      const subs = getSocketSubs(socket);
      const targets = args.length > 1 ? args.slice(1) : [...subs];
      if (targets.length === 0) {
        socket.write(encodeArray(["unsubscribe", null, 0]));
        return;
      }
      for (const ch of targets) {
        if (ch === null) continue;
        const remaining = unsubscribeSocket(socket, ch);
        socket.write(encodeArray(["unsubscribe", ch, remaining]));
      }
      return;
    }

    if (cmd === "PUBLISH") {
      const ch = args[1];
      const message = args[2] ?? "";
      const set = channels.get(ch);
      let delivered = 0;
      if (set) {
        const frame = encodeArray(["message", ch, message]);
        for (const subscriber of set) {
          if (!subscriber.destroyed && subscriber.writable) {
            subscriber.write(frame);
            delivered += 1;
          }
        }
      }
      socket.write(`:${delivered}\r\n`);
      return;
    }

    socket.write(`-ERR unknown command '${cmd}'\r\n`);
  });

  socket.on("data", (chunk) => parser.push(chunk));
  socket.on("close", () => cleanupSocket(socket));
  socket.on("error", () => cleanupSocket(socket));
});

server.listen(port, host, () => {
  console.log(`Fake Redis (RESP2 pub/sub) listening on ${host}:${port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
