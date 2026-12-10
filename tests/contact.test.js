import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest, makeMessage, RateLimiter } from "../worker/index.js";

class MemoryStorage {
  data = new Map();
  alarmTime = null;
  queue = Promise.resolve();
  async get(key) {
    return structuredClone(this.data.get(key));
  }
  async put(key, value) {
    this.data.set(key, structuredClone(value));
  }
  async delete(keys) {
    for (const key of keys) this.data.delete(key);
  }
  async getAlarm() {
    return this.alarmTime;
  }
  async setAlarm(value) {
    this.alarmTime = value;
  }
  async list({ startAfter, limit }) {
    return new Map(
      [...this.data]
        .sort(([a], [b]) => a.localeCompare(b))
        .filter(([key]) => !startAfter || key > startAfter)
        .slice(0, limit),
    );
  }
  transaction(fn) {
    const result = this.queue.then(() => fn(this));
    this.queue = result.catch(() => {});
    return result;
  }
}
function setup() {
  const storage = new MemoryStorage();
  const limiter = new RateLimiter({ storage });
  const env = {
    ALLOWED_ORIGIN: "https://portfolio.example",
    TURNSTILE_HOSTNAME: "portfolio.example",
    TURNSTILE_SECRET: "test-secret",
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REFRESH_TOKEN: "refresh",
    GMAIL_ADDRESS: "owner@gmail.com",
    RATE_LIMIT_SECRET: "test-rate-limit-secret",
    RATE_LIMITER: {
      idFromName: () => "global",
      get: () => ({
        fetch: (url, init) => limiter.fetch(new Request(url, init)),
      }),
    },
  };
  const calls = [];
  const network = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("siteverify"))
      return Response.json({
        success: true,
        hostname: env.TURNSTILE_HOSTNAME,
        action: "contact",
      });
    if (url.includes("oauth2"))
      return Response.json({ access_token: "access" });
    return Response.json({ id: "sent-message" });
  };
  return { env, calls, network, storage, limiter };
}
const payload = {
  name: "Test Person",
  email: "visitor@example.com",
  message: "I would like to discuss a Unity game project.",
  website: "",
  token: "valid-token",
};
function request(data = payload, headers = {}, method = "POST") {
  return new Request("https://api.example/contact", {
    method,
    headers: {
      Origin: "https://portfolio.example",
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
      ...headers,
    },
    ...(method === "POST"
      ? { body: typeof data === "string" ? data : JSON.stringify(data) }
      : {}),
  });
}

test("delivers only after verification and encodes a fixed recipient with safe reply-to", async () => {
  const { env, calls, network } = setup();
  const result = await handleRequest(request(), env, network);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true });
  assert.equal(calls.length, 3);
  const mime = Buffer.from(
    JSON.parse(calls[2].init.body).raw,
    "base64url",
  ).toString();
  assert.match(mime, /To: owner@gmail.com\r\n/);
  assert.match(mime, /Reply-To: visitor@example.com\r\n/);
  assert.match(mime, /Content-Type: text\/plain/);
});
test("blocks foreign origins and unexpected content types without contacting providers", async () => {
  const { env, calls, network } = setup();
  assert.equal(
    (
      await handleRequest(
        request(payload, { Origin: "https://evil.example" }),
        env,
        network,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handleRequest(
        request(payload, { "Content-Type": "text/plain" }),
        env,
        network,
      )
    ).status,
    415,
  );
  assert.equal(calls.length, 0);
});
test("supports exact-origin preflight and rejects unsupported methods", async () => {
  const { env, network } = setup();
  const preflight = await handleRequest(
    request(null, {}, "OPTIONS"),
    env,
    network,
  );
  assert.equal(preflight.status, 204);
  assert.equal(
    preflight.headers.get("Access-Control-Allow-Origin"),
    env.ALLOWED_ORIGIN,
  );
  assert.equal(
    (await handleRequest(request(null, {}, "GET"), env, network)).status,
    405,
  );
});
test("rejects honeypots, header injection, malformed JSON and missing tokens", async () => {
  const { env, calls, network } = setup();
  for (const bad of [
    { ...payload, website: "spam" },
    { ...payload, email: "visitor@example.com\r\nBcc: victim@example.com" },
    { ...payload, name: "A\r\nBcc: X" },
    { ...payload, token: "" },
    { ...payload, message: "short" },
    "not json",
    null,
  ]) {
    assert.equal((await handleRequest(request(bad), env, network)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("enforces a streaming request byte limit", async () => {
  const { env, calls, network } = setup();
  assert.equal(
    (await handleRequest(request("x".repeat(16385)), env, network)).status,
    413,
  );
  assert.equal(calls.length, 0);
});
test("rejects wrong Turnstile hostname, action, and failed verification", async () => {
  for (const verification of [
    { success: false },
    { success: true, hostname: "evil.example", action: "contact" },
    { success: true, hostname: "portfolio.example", action: "other" },
  ]) {
    const { env } = setup();
    let calls = 0;
    const result = await handleRequest(request(), env, async () => {
      calls++;
      return Response.json(verification);
    });
    assert.equal(result.status, 400);
    assert.equal(calls, 1);
  }
});
test("fails closed without configuration, trusted IP, or rate limiter", async () => {
  const { env, calls, network } = setup();
  assert.equal(
    (
      await handleRequest(
        request(),
        { ...env, GOOGLE_REFRESH_TOKEN: "" },
        network,
      )
    ).status,
    503,
  );
  assert.equal(
    (
      await handleRequest(
        request(payload, { "CF-Connecting-IP": "" }),
        env,
        network,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handleRequest(
        request(),
        {
          ...env,
          RATE_LIMITER: {
            idFromName() {
              throw Error("unavailable");
            },
          },
        },
        network,
      )
    ).status,
    503,
  );
  assert.equal(calls.length, 0);
});
test("prevents duplicate delivery", async () => {
  const { env, calls, network } = setup();
  assert.equal((await handleRequest(request(), env, network)).status, 200);
  assert.equal((await handleRequest(request(), env, network)).status, 429);
  assert.equal(
    calls.filter((call) => call.url.includes("messages/send")).length,
    1,
  );
});
test("enforces persistent sender limits across different IPs", async () => {
  const { env, network } = setup();
  for (let i = 0; i < 4; i++) {
    const result = await handleRequest(
      request(
        { ...payload, message: payload.message + i },
        { "CF-Connecting-IP": "192.0.2." + i },
      ),
      env,
      network,
    );
    assert.equal(result.status, i < 3 ? 200 : 429);
  }
});
test("limits invalid attempts before provider verification", async () => {
  const { env, calls, network } = setup();
  for (let i = 0; i < 11; i++)
    assert.equal(
      (await handleRequest(request({}), env, network)).status,
      i < 10 ? 400 : 429,
    );
  assert.equal(calls.length, 0);
});
test("global daily quota stops distributed senders", async () => {
  const { env, network } = setup();
  for (let i = 0; i < 31; i++) {
    const result = await handleRequest(
      request(
        { ...payload, email: `visitor${i}@example.com` },
        { "CF-Connecting-IP": `192.0.2.${i}` },
      ),
      env,
      network,
    );
    assert.equal(result.status, i < 30 ? 200 : 429);
  }
});
test("quota reservations are atomic under concurrent requests and survive new instances", async () => {
  const { storage, limiter } = setup();
  const reserve = (instance) =>
    instance.fetch(
      new Request("https://internal", {
        method: "POST",
        body: JSON.stringify([{ key: "test", limit: 3, window: 3600000 }]),
      }),
    );
  const results = await Promise.all(
    Array.from({ length: 15 }, () => reserve(limiter)),
  );
  assert.equal(results.filter((r) => r.status === 204).length, 3);
  assert.equal((await reserve(new RateLimiter({ storage }))).status, 429);
  await storage.put("test", { count: 3, expires: Date.now() - 1 });
  assert.equal((await reserve(limiter)).status, 204);
});
test("provider failures never return a success or expose secrets", async () => {
  for (const failAt of ["siteverify", "oauth2", "messages/send"]) {
    const { env, network } = setup();
    const response = await handleRequest(request(), env, (url, init) =>
      url.includes(failAt)
        ? Promise.resolve(
            new Response("private provider details", { status: 500 }),
          )
        : network(url, init),
    );
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /private provider details/);
  }
});
test("unicode body remains intact and HTML is sent only as plain text", () => {
  const mime = Buffer.from(
    makeMessage(
      { ...payload, message: "سلام <script>alert(1)</script>" },
      "owner@gmail.com",
    ),
    "base64url",
  ).toString();
  const decoded = Buffer.from(mime.split("\r\n\r\n")[1], "base64").toString();
  assert.match(decoded, /سلام <script>/);
  assert.match(mime, /text\/plain/);
});
