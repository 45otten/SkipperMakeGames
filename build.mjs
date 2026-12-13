import fs from "node:fs";
import { execFileSync } from "node:child_process";
const projects = JSON.parse(fs.readFileSync("src/projects.json", "utf8"));
const esc = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const cards = (platform) => projects.filter(p => p.platform === platform)
  .map(
    (p, i) =>
      '<article class="game-card"><div class="game-cover motif-' +
      p.motif +
      '" aria-hidden="true"><span class="cover-index">SK / ' +
      p.number +
      '</span><div class="cover-art"><i></i><i></i><i></i><i></i><i></i></div><span class="cover-word">' +
      esc(p.genre) +
      '</span><span class="cover-caption">' +
      (p.platform === "WebGL" ? "PLAY ONLINE" : p.tags.includes("2D") ? "2D" : "3D") +
      ' / '+esc(p.platform)+'</span></div><div class="game-body"><p class="eyebrow">'+esc(p.platform)+' <span>/ ' +
      esc(p.genre) +
      "</span></p><h4>" +
      esc(p.title) +
      "</h4>" +
      (p.platform === "WebGL" ? "" : "<p>" + esc(p.description) + "</p>") +
      '<div class="tags">' +
      p.tags
        .filter((t) => t !== "Android")
        .map((t) => "<span>" + esc(t) + "</span>")
        .join("") +
      "</div>" + (p.url ? '<button type="button" class="play-link game-launch" data-url="'+esc(p.url)+'" data-destination="'+esc(p.destination || new URL(p.url).hostname)+'" data-game="'+esc(p.title)+'" aria-label="Open '+esc(p.title)+' on '+esc(p.destination || new URL(p.url).hostname)+'">View game <span aria-hidden="true">↗</span></button>' : "")+ "</div></article>",
  )
  .join("\n");
fs.mkdirSync("assets/fonts", { recursive: true });
fs.mkdirSync("dist/assets", { recursive: true });
execFileSync(
  process.execPath,
  [
    "node_modules/@tailwindcss/cli/dist/index.mjs",
    "-i",
    "src/styles.css",
    "-o",
    "assets/styles.css",
    "--minify",
  ],
  { stdio: "inherit" },
);
const html = fs
  .readFileSync("src/page.html", "utf8")
  .replace("<!-- PROJECT_CARDS -->", cards("Android")).replace("<!-- WEBGL_CARDS -->", cards("WebGL"));
fs.writeFileSync("index.html", html);
fs.writeFileSync("dist/index.html", html);
fs.copyFileSync("src/app.js", "assets/app.js");
for (const name of fs.readdirSync("public"))
  fs.copyFileSync("public/" + name, "assets/" + name);
for (const family of ["space-grotesk", "manrope"]) {
  fs.copyFileSync(
    `node_modules/@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`,
    `assets/fonts/${family}.woff2`,
  );
  fs.copyFileSync(
    `node_modules/@fontsource-variable/${family}/LICENSE`,
    `assets/fonts/${family}-LICENSE.txt`,
  );
}
fs.cpSync("assets", "dist/assets", { recursive: true });
fs.writeFileSync(".nojekyll", "");
fs.writeFileSync("dist/.nojekyll", "");
console.log("Built portfolio with " + projects.length + " projects.");
