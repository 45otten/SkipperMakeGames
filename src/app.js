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
let lastPixel = null;
let pixelIndex = 0;
const pixelPalette = ["#f4cb83", "#e9ad55", "#bb793f", "#a04b68", "#d083a0", "#78529f", "#b393d4"];
const pixelLifetime = 560;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  context?.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function draw(now) {
  frame = 0;
  context.clearRect(0, 0, innerWidth, innerHeight);
  points = points.filter((point) => now - point.time < pixelLifetime);
  for (const point of points) {
    const age = (now - point.time) / pixelLifetime;
    const size = age < .45 ? point.size : age < .78 ? 4 : 2;
    context.globalAlpha = (1 - age) * .8;
    context.fillStyle = point.color;
    // Integer grid positions and stepped shrinking give a crisp pixel-art finish.
    const x = Math.round((point.x + point.driftX * age) / 2) * 2;
    const y = Math.round((point.y + point.driftY * age) / 2) * 2;
    context.fillRect(x - size / 2, y - size / 2, size, size);
  }
  context.globalAlpha = 1;
  if (points.length) frame = requestAnimationFrame(draw);
}
function stopTrail() {
  points = [];
  lastPixel = null;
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
    const now = performance.now();
    const current = { x: event.clientX, y: event.clientY, time: now };
    const previous = lastPixel && now - lastPixel.time < 100 ? lastPixel : current;
    const distance = Math.hypot(current.x - previous.x, current.y - previous.y);
    if (lastPixel && previous !== current && distance < 7) return;
    const steps = Math.min(12, Math.max(1, Math.floor(distance / 7)));
    for (let i = 1; i <= steps; i++) {
      const fraction = i / steps;
      const index = pixelIndex++;
      points.push({
        x: previous.x + (current.x - previous.x) * fraction,
        y: previous.y + (current.y - previous.y) * fraction,
        time: now,
        size: index % 3 === 0 ? 8 : 6,
        color: pixelPalette[index % pixelPalette.length],
        driftX: index % 2 === 0 ? -5 : 5,
        driftY: 6 + index % 4 * 2,
      });
    }
    lastPixel = current;
    if (points.length > 90) points.splice(0, points.length - 90);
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

// Each platform has its own progressive disclosure; search covers every card.
const platformButtons = [...document.querySelectorAll('[data-platform]')];
const search = document.querySelector('#project-search');
const library = ['android','webgl','pc'].map(id => {
 const section=document.getElementById(id);
 const cards=[...section.querySelectorAll('.game-card')];
 const more=document.createElement('button');
 more.type='button'; more.className='show-more';
 section.append(more);
 const group={id,section,cards,more,limit:6};
 more.addEventListener('click',()=>{group.limit+=6;updateProjects();});
 return group;
});
let activePlatform='all';
function updateProjects(){
 const query=search.value.trim().toLowerCase();let matches=0,shown=0;
 for(const group of library){
  const selected=activePlatform==='all'||activePlatform===group.id;
  const found=group.cards.filter(card=>card.textContent.toLowerCase().includes(query));
  group.section.hidden=!selected||(query!==''&&found.length===0);
  group.cards.forEach(card=>{card.hidden=!selected||!found.includes(card)||found.indexOf(card)>=group.limit;});
  group.more.hidden=!selected||found.length<=group.limit;
  group.more.textContent='Show more '+(group.id==='webgl'?'WebGL':'Android')+' games ('+Math.max(0,found.length-group.limit)+' remaining)';
  if(selected){matches+=found.length;shown+=Math.min(found.length,group.limit);}
 }
 document.querySelector('#project-results').textContent=matches?`Showing ${shown} of ${matches} games`:(activePlatform==='pc'&&!query?'PC projects coming later.':'No games match your search.');
 platformButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.platform===activePlatform)));
}
platformButtons.forEach(button=>button.addEventListener('click',()=>{activePlatform=button.dataset.platform;library.forEach(g=>g.limit=6);updateProjects();}));
search.addEventListener('input',()=>{library.forEach(g=>g.limit=6);updateProjects();});
updateProjects();

// Short entrance animations only when content enters view; nothing is hidden
// by default, so no-JS pages and newly filtered cards remain readable.
const entranceObserver = new IntersectionObserver(entries=>{
 for(const entry of entries){
  if(!entry.isIntersecting)continue;
  entranceObserver.unobserve(entry.target);
  if(!motion.matches)entry.target.animate([{opacity:.35,transform:'translateY(18px)'},{opacity:1,transform:'translateY(0)'}],{duration:480,easing:'cubic-bezier(.2,.7,.2,1)'});
 }
},{threshold:.08});
document.querySelectorAll('.section-heading,.game-card,.experience-list article').forEach(el=>entranceObserver.observe(el));
motion.addEventListener('change',()=>{if(motion.matches)document.getAnimations().forEach(animation=>animation.cancel());});
document.querySelectorAll('[data-open-platform]').forEach(link=>link.addEventListener('click',()=>{activePlatform=link.dataset.openPlatform;search.value='';library.forEach(group=>group.limit=6);updateProjects();}));

// The stretched button makes the whole card interactive, including keyboard use.
const leaveDialog = document.querySelector('#leave-dialog');
const leaveContinue = document.querySelector('#leave-continue');
let launchSource;
document.querySelector('#projects').addEventListener('click',event=>{
 const trigger=event.target.closest('.game-launch');
 if(!trigger)return;
 const url=new URL(trigger.dataset.url);
 if(url.protocol!=='https:')return;
 launchSource=trigger;
 document.querySelector('#leave-platform').textContent=trigger.dataset.destination;
 document.querySelector('#leave-game').textContent=trigger.dataset.game;
 leaveContinue.href=url.href;
 leaveDialog.showModal();
 document.querySelector('#leave-cancel').focus();
});
document.querySelector('#leave-cancel').addEventListener('click',()=>leaveDialog.close());
leaveContinue.addEventListener('click',()=>leaveDialog.close());
leaveDialog.addEventListener('click',event=>{if(event.target===leaveDialog){const r=leaveDialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)leaveDialog.close();}});
leaveDialog.addEventListener('close',()=>{launchSource?.focus();});
