import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";

const server = spawn(process.execPath, ["dev-server.mjs"], {
  windowsHide: true,
  stdio: "pipe",
});
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.once("data", resolve);
    server.once("error", reject);
    server.once("exit", (code) =>
      reject(Error("Preview server exited: " + code)),
    );
  });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  await fs.mkdir("test-results", { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto("http://127.0.0.1:4173");
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(
        () =>
          document.fonts.check('500 16px "Space Grotesk"') &&
          document.fonts.check('400 16px "Manrope"'),
      ),
      true,
    );
    assert.equal(
      await page.locator(".cover-word").first().textContent(),
      "Fighting",
    );
    const darkSurfaces = await page.evaluate(() =>
      ["body", ".work-section", ".game-card", ".contact-section"].every(
        (selector) => {
          const rgb = getComputedStyle(document.querySelector(selector))
            .backgroundColor.match(/\d+/g)
            .slice(0, 3)
            .map(Number);
          return Math.max(...rgb) < 65;
        },
      ),
    );
    assert.equal(darkSurfaces, true, "Page surfaces must stay dark");
    await page.waitForFunction(() =>
      document
        .querySelector("#form-status")
        .textContent.includes("not available yet"),
    );
    assert.equal(await page.locator(".game-card").count(), 21);
    assert.equal(
      await page
        .locator("#experience")
        .innerText()
        .then((text) => /Game Dice/i.test(text)),
      false,
    );
    assert.equal(await page.locator('.game-launch').count(), 21);
    assert.equal(await page.locator("#send-button").isDisabled(), true);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      `Horizontal overflow at ${width}px`,
    );
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: `test-results/portfolio-${width}.png`,
        fullPage: true,
      });
    if (width <= 640) {
      await page.locator("#menu-toggle").click();
      assert.equal(
        await page.locator("#menu-toggle").getAttribute("aria-expanded"),
        "true",
      );
      await page.keyboard.press("Escape");
      assert.equal(
        await page.locator("#menu-toggle").getAttribute("aria-expanded"),
        "false",
      );
      await page.locator("#menu-toggle").click();
      await page.locator('#nav-links a[href="#projects"]').click();
      assert.equal(
        await page.locator("#menu-toggle").getAttribute("aria-expanded"),
        "false",
      );
    }
  }
  await page.locator('[data-platform="webgl"]').click();
  assert.equal(await page.locator('.game-card:visible').count(),6);
  await page.locator('#webgl .show-more').click();
  assert.equal(await page.locator('.game-card:visible').count(),10);
  await page.locator('#project-search').fill('hockey');
  assert.equal(await page.locator('.game-card:visible').count(),1);
  assert.match(await page.locator('.game-card:visible').innerText(),/Air Hockey Club/);
  await page.locator('#project-search').fill('no-such-game');
  assert.equal(await page.locator('.game-card:visible').count(),0);
  await page.locator('#project-search').fill('');
  await page.locator('[data-platform="pc"]').click();
  assert.equal(await page.locator('#pc').isVisible(),true);
  page.setDefaultTimeout(10000);
  await page.locator('[data-platform="android"]').click();
  await page.locator('#android').scrollIntoViewIfNeeded();
  { const box=await page.locator('#android .game-cover').first().boundingBox(); await page.mouse.click(box.x+box.width/2,box.y+box.height/2); }
  assert.equal(await page.locator('#leave-dialog').isVisible(),true);
  assert.equal(await page.locator('#leave-platform').textContent(),'Google Play');
  await page.locator('#leave-cancel').click();
  assert.equal(await page.locator('#leave-dialog').isVisible(),false);
  await page.locator('#android .game-launch').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#leave-dialog').isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#leave-dialog').isVisible(),false);
  await page.locator('[data-platform="webgl"]').click();
  { const box=await page.locator('#webgl .game-cover').first().boundingBox(); await page.mouse.click(box.x+box.width/2,box.y+box.height/2); }
  assert.equal(await page.locator('#leave-platform').textContent(),'Pop Games');
  const destination=await page.locator('#leave-continue').getAttribute('href');
  assert.equal(destination,'https://pop.games/games/glossy-nails/');
  await page.context().route('https://pop.games/**',route=>route.fulfill({body:'Test game destination',contentType:'text/plain'}));
  const popupPromise=page.waitForEvent('popup');
  await page.locator('#leave-continue').click();
  const popup=await popupPromise;
  await popup.waitForLoadState();
  assert.equal(popup.url(),destination);
  await popup.close();
  assert.equal(await page.locator('#leave-dialog').isVisible(),false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 960 });
  assert.equal(await page.locator("#cursor-trail").isVisible(), false);
  // Regression: the original bug affected root HTML, not the dist preview.
  await page.goto("http://127.0.0.1:4173/portfolio/");
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(16, 13, 18)",
  );
  assert.equal(await page.locator(".game-card").count(), 21);
  await page.goto(pathToFileURL(path.resolve("index.html")).href);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(16, 13, 18)",
  );
  assert.equal(await page.locator(".game-card").count(), 21);
  assert.equal(
    await page.evaluate(() => document.fonts.check('500 16px "Space Grotesk"')),
    true,
  );
  assert.equal(
    await fs.readFile("index.html", "utf8"),
    await fs.readFile("dist/index.html", "utf8"),
  );
  assert.equal(
    await fs.readFile("assets/styles.css", "utf8"),
    await fs.readFile("dist/assets/styles.css", "utf8"),
  );

  // Exercise the actual frontend with a local mock of the external verifier/API.
  await page.route("**/site-config.json", (route) =>
    route.fulfill({
      json: {
        contactEndpoint: "https://contact.example/contact",
        turnstileSiteKey: "test",
      },
    }),
  );
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile={render:(el,options)=>{window.verifyContact=()=>options.callback('test-token');window.verifyContact();return 1;},reset:()=>{}};window.onContactVerificationReady();`,
    }),
  );
  let submissions = 0;
  await page.route("https://contact.example/contact", (route) => {
    submissions++;
    return route.fulfill({
      json: { ok: true },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.goto("http://127.0.0.1:4173");
  await page.waitForFunction(
    () => !document.querySelector("#send-button").disabled,
  );
  await page.locator("#name").fill("Test Person");
  await page.locator("#email").fill("test@example.com");
  await page
    .locator("#message")
    .fill("I would like to discuss a Unity game project.");
  await page.locator("#send-button").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#form-status")
      .textContent.startsWith("Message sent."),
  );
  assert.equal(submissions, 1);
  assert.equal(await page.locator("#message").inputValue(), "");
  assert.equal(await page.locator("#send-button").isDisabled(), true);
  await page.unroute("https://contact.example/contact");
  await page.route("https://contact.example/contact", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Messaging is temporarily unavailable." },
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.evaluate(() => window.verifyContact());
  await page.locator("#name").fill("Test Person");
  await page.locator("#email").fill("test@example.com");
  await page.locator("#message").fill("Keep this message when delivery fails.");
  await page.locator("#send-button").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#form-status")
      .textContent.includes("temporarily unavailable"),
  );
  assert.equal(
    await page.locator("#message").inputValue(),
    "Keep this message when delivery fails.",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Passed: 5 viewport widths, project sections, mobile navigation, reduced motion, contact success/failure, and no JavaScript errors.",
  );
} finally {
  await browser?.close();
  server.kill();
}
