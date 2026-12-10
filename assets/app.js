const assetBase = new URL(".", document.currentScript.src);
const toggle = document.querySelector("#menu-toggle");
const nav = document.querySelector("#nav-links");
function closeMenu() {
  toggle.setAttribute("aria-expanded", "false");
  nav.classList.remove("is-open");
}
toggle.addEventListener("click", () => {
  const open = toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(open));
  nav.classList.toggle("is-open", open);
});
nav.addEventListener("click", (event) => {
  if (event.target.closest("a")) closeMenu();
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    toggle.getAttribute("aria-expanded") === "true"
  ) {
    closeMenu();
    toggle.focus();
  }
});
matchMedia("(min-width: 641px)").addEventListener("change", closeMenu);
document.querySelector("#year").textContent = new Date().getFullYear();

// The native cursor stays visible. Animation stops when its short trail fades.
const canvas = document.querySelector("#cursor-trail");
const context = canvas.getContext("2d");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const pointer = matchMedia("(pointer: fine)");
let points = [];
let frame = 0;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  context?.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function draw(now) {
  frame = 0;
  context.clearRect(0, 0, innerWidth, innerHeight);
  points = points.filter((point) => now - point.time < 330);
  for (const point of points) {
    const fade = 1 - (now - point.time) / 330;
    context.beginPath();
    context.fillStyle = `rgba(255,191,63,${fade * 0.65})`;
    context.arc(point.x, point.y, Math.max(0.1, fade * 3.5), 0, Math.PI * 2);
    context.fill();
  }
  if (points.length) frame = requestAnimationFrame(draw);
}
function stopTrail() {
  points = [];
  cancelAnimationFrame(frame);
  frame = 0;
  context?.clearRect(0, 0, innerWidth, innerHeight);
}
resize();
window.addEventListener("resize", resize);
motion.addEventListener("change", stopTrail);
pointer.addEventListener("change", stopTrail);
document.addEventListener("visibilitychange", stopTrail);
document.addEventListener("pointerleave", stopTrail);
window.addEventListener(
  "pointermove",
  (event) => {
    if (
      !context ||
      motion.matches ||
      !pointer.matches ||
      event.pointerType === "touch" ||
      document.hidden
    )
      return;
    points.push({
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    });
    if (points.length > 40) points.shift();
    if (!frame) frame = requestAnimationFrame(draw);
  },
  { passive: true },
);

const form = document.querySelector("#contact-form");
const status = document.querySelector("#form-status");
const submit = document.querySelector("#send-button");
let config, widget;
let token = "";
let busy = false;
function setToken(value) {
  token = value;
  submit.disabled = busy || !token;
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !token || !config || !form.reportValidity()) return;
  busy = true;
  submit.disabled = true;
  status.textContent = "Sending your message…";
  const fields = new FormData(form);
  try {
    const response = await fetch(config.contactEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: fields.get("name"),
        email: fields.get("email"),
        message: fields.get("message"),
        website: fields.get("website"),
        token,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok)
      throw new Error(
        response.status === 429
          ? "Too many attempts. Please try again later."
          : result.error || "Your message could not be sent. Please try again.",
      );
    status.textContent = "Message sent. Thanks for getting in touch!";
    form.reset();
  } catch (error) {
    status.textContent =
      error.name === "TimeoutError"
        ? "Delivery could not be confirmed. Please wait before trying again."
        : error.message === "Failed to fetch"
          ? "Could not connect. Check your connection and try again."
          : error.message;
  } finally {
    busy = false;
    setToken("");
    if (window.turnstile && widget !== undefined)
      window.turnstile.reset(widget);
  }
});
async function initContact() {
  if (location.protocol === "file:") {
    status.textContent = "Open the hosted portfolio to send a message.";
    return;
  }
  try {
    const response = await fetch(new URL("site-config.json", assetBase));
    if (!response.ok) throw Error();
    config = await response.json();
    if (!config.contactEndpoint || !config.turnstileSiteKey) {
      status.textContent =
        "The contact form is not available yet. Please check back soon.";
      return;
    }
    if (new URL(config.contactEndpoint).protocol !== "https:") throw Error();
    window.onContactVerificationReady = () => {
      widget = window.turnstile.render("#verification", {
        sitekey: config.turnstileSiteKey,
        action: "contact",
        theme: "light",
        size: "flexible",
        callback: (value) => {
          setToken(value);
          status.textContent = "Ready when you are.";
        },
        "expired-callback": () => {
          setToken("");
          status.textContent = "Please complete verification again.";
        },
        "error-callback": () => {
          setToken("");
          status.textContent =
            "Verification could not load. Please refresh and try again.";
        },
      });
    };
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onContactVerificationReady&render=explicit";
    script.async = true;
    script.onerror = () => {
      status.textContent =
        "Verification could not load. Please refresh and try again.";
    };
    document.head.append(script);
    status.textContent = "Complete verification to send your message.";
  } catch {
    status.textContent =
      "The contact form is temporarily unavailable. Please try again later.";
  }
}
initContact();
