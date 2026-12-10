// Public frontend: GitHub Pages. Secrets and email delivery: this Worker only.
const MAX_BODY = 16384;
const HOUR = 3600000;
const DAY = 86400000;
const emailPattern =
  /^[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,63}$/;
const validEmail = (value) =>
  typeof value === "string" && value.length <= 254 && emailPattern.test(value);

export function validatePayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { name, email, message, token, website } = value;
  if (![name, email, message, token].every((v) => typeof v === "string"))
    return null;
  if (website !== undefined && (typeof website !== "string" || website.length))
    return null;
  if (
    name.trim().length < 2 ||
    name.length > 80 ||
    /[\x00-\x1f\x7f]/.test(name)
  )
    return null;
  if (!validEmail(email.trim()) || /[\r\n]/.test(email)) return null;
  if (
    message.trim().length < 20 ||
    message.length > 3000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)
  )
    return null;
  if (!token.length || token.length > 2048) return null;
  return {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    message: message.trim(),
    token,
  };
}

async function readBody(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY)
    throw Error("size");
  const reader = request.body?.getReader();
  if (!reader) throw Error("body");
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw Error("size");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function fingerprint(value, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return [
    ...new Uint8Array(
      await crypto.subtle.sign("HMAC", key, encoder.encode(value)),
    ),
  ]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}

async function reserve(env, rules) {
  const limiter = env.RATE_LIMITER.get(
    env.RATE_LIMITER.idFromName("portfolio-contact"),
  );
  const response = await limiter.fetch("https://limiter.internal/reserve", {
    method: "POST",
    body: JSON.stringify(rules),
  });
  if (response.status === 429) return false;
  if (!response.ok) throw Error("limiter");
  return true;
}

function base64(value) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}
export function makeMessage(payload, inbox) {
  // Fixed recipient and subject: no visitor-controlled routing or header injection.
  const body = base64(
    `Name: ${payload.name}\nEmail: ${payload.email}\n\n${payload.message}`,
  )
    .match(/.{1,76}/g)
    .join("\r\n");
  const mime = [
    `From: ${inbox}`,
    `To: ${inbox}`,
    `Reply-To: ${payload.email}`,
    "Subject: Portfolio project enquiry",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
  return base64(mime)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function handleRequest(request, env, network = fetch) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
  };
  if (origin && origin === env.ALLOWED_ORIGIN)
    headers["Access-Control-Allow-Origin"] = origin;
  const reply = (status, body) =>
    new Response(JSON.stringify(body), { status, headers });
  if (new URL(request.url).pathname !== "/contact")
    return reply(404, { error: "Not found." });
  if (!origin || origin !== env.ALLOWED_ORIGIN)
    return reply(403, { error: "Request not allowed." });
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      },
    });
  if (request.method !== "POST")
    return reply(405, { error: "Method not allowed." });
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return reply(415, { error: "JSON required." });
  const secrets = [
    "TURNSTILE_SECRET",
    "TURNSTILE_HOSTNAME",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REFRESH_TOKEN",
    "GMAIL_ADDRESS",
    "RATE_LIMIT_SECRET",
  ];
  if (
    secrets.some((key) => !env[key]) ||
    !env.RATE_LIMITER ||
    !validEmail(env.GMAIL_ADDRESS)
  )
    return reply(503, { error: "Messaging is temporarily unavailable." });
  // Cloudflare supplies this header; never accept client X-Forwarded-For values.
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return reply(403, { error: "Request not allowed." });
  try {
    const ipKey = await fingerprint(ip, env.RATE_LIMIT_SECRET);
    if (
      !(await reserve(env, [
        { key: "attempt:" + ipKey, limit: 10, window: HOUR },
        { key: "attempt:global", limit: 200, window: HOUR },
      ]))
    )
      return reply(429, {
        error: "Too many attempts. Please try again later.",
      });
    let payload;
    try {
      payload = validatePayload(await readBody(request));
    } catch (error) {
      return reply(error.message === "size" ? 413 : 400, {
        error: "Invalid message.",
      });
    }
    if (!payload)
      return reply(400, {
        error: "Check your name, email, message, and verification.",
      });
    const check = await network(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET,
          response: payload.token,
          remoteip: ip,
        }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!check.ok) throw Error("verification unavailable");
    const verification = await check.json();
    if (
      !verification.success ||
      verification.hostname !== env.TURNSTILE_HOSTNAME ||
      verification.action !== "contact"
    )
      return reply(400, { error: "Please complete verification again." });
    const emailKey = await fingerprint(payload.email, env.RATE_LIMIT_SECRET);
    const duplicateKey = await fingerprint(
      payload.email + "\n" + payload.message,
      env.RATE_LIMIT_SECRET,
    );
    if (
      !(await reserve(env, [
        { key: "send:ip:" + ipKey, limit: 3, window: HOUR },
        { key: "send:email:" + emailKey, limit: 3, window: HOUR },
        { key: "duplicate:" + duplicateKey, limit: 1, window: 600000 },
        { key: "send:global", limit: 30, window: DAY },
      ]))
    )
      return reply(429, {
        error: "Too many attempts. Please try again later.",
      });
    const oauth = await network("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: env.GOOGLE_REFRESH_TOKEN,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!oauth.ok) throw Error("oauth");
    const { access_token } = await oauth.json();
    if (!access_token) throw Error("oauth");
    const delivery = await network(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw: makeMessage(payload, env.GMAIL_ADDRESS) }),
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!delivery.ok || !(await delivery.json()).id) throw Error("delivery");
    return reply(200, { ok: true });
  } catch {
    // Fail closed; no secrets or provider response bodies are returned or logged.
    return reply(503, {
      error:
        "Your message could not be confirmed. Please wait before trying again.",
    });
  }
}
export default { fetch: (request, env) => handleRequest(request, env) };

// One globally shared Durable Object. Transactions keep quotas atomic across
// concurrent requests and persist them across Worker restarts and instances.
export class RateLimiter {
  constructor(state) {
    this.storage = state.storage;
  }
  async fetch(request) {
    const rules = await request.json();
    const now = Date.now();
    const allowed = await this.storage.transaction(async (transaction) => {
      const updates = [];
      for (const rule of rules) {
        const saved = await transaction.get(rule.key);
        const bucket =
          saved && saved.expires > now
            ? saved
            : { count: 0, expires: now + rule.window };
        if (bucket.count >= rule.limit) return false;
        updates.push([rule.key, { ...bucket, count: bucket.count + 1 }]);
      }
      for (const [key, bucket] of updates) await transaction.put(key, bucket);
      return true;
    });
    if ((await this.storage.getAlarm()) === null)
      await this.storage.setAlarm(now + HOUR);
    return new Response(null, { status: allowed ? 204 : 429 });
  }
  async alarm() {
    const now = Date.now();
    let startAfter;
    let remaining = false;
    while (true) {
      const batch = await this.storage.list({
        limit: 500,
        ...(startAfter ? { startAfter } : {}),
      });
      if (!batch.size) break;
      const expired = [];
      for (const [key, bucket] of batch) {
        startAfter = key;
        if (bucket.expires <= now) expired.push(key);
        else remaining = true;
      }
      if (expired.length) await this.storage.delete(expired);
      if (batch.size < 500) break;
    }
    if (remaining) await this.storage.setAlarm(now + HOUR);
  }
}
