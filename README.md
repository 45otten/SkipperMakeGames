# Abdul Ahad — portfolio

Dark design with near-black cherry (`#100d12`), burgundy surfaces, warm text (`#e9dfc5`), and restrained amber (`#e9ad55`) accents. Space Grotesk and Manrope are bundled locally, including their licenses; no font CDN is required. There are no white backgrounds, stock images, reference designs, or outbound page links. Decorative game covers show each game's genre and use original CSS artwork, not gameplay screenshots. The only third-party browser script is Turnstile, loaded after contact configuration is supplied.

## Local development

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev
```

The preview runs on localhost port 4173. Re-run the build after editing; the preview server does not hot reload.

```sh
npm test
npm run build
```

The build generates two identical ready-to-view copies: root `index.html` plus `assets/`, and `dist/`. Opening the root `index.html` directly loads the styles, local fonts, navigation, and all project cards. Sending a message requires the hosted site and configured backend. The Actions workflow deploys `dist/`; GitHub Pages branch deployment also works when `index.html`, `assets/`, and `.nojekyll` are committed together.

## Structure

- `src/page.html`: semantic page template; edit page content here.
- `index.html` and `assets/`: generated, committed static site for direct opening and branch-based hosting. Rebuild after source changes.
- `src/styles.css`: Tailwind entry point, palette, custom illustration and component styles.
- `src/app.js`: navigation, accessible cursor trail, contact form.
- `src/projects.json`: all 11 existing Android projects; edit titles, genres, artwork motifs, and descriptions here.
- `build.mjs`: generates static project cards and compiles Tailwind, with no runtime CDN.
- `public/site-config.json`: public API endpoint and Turnstile site key only.
- `worker/index.js`: isolated email endpoint and persistent spam quotas.
- `tests/contact.test.js`: server-side security and delivery-path tests with mocked providers.
- `tests/check-ui.mjs`: browser checks for mobile layouts, dark surfaces, custom fonts, direct file opening, repository subpaths, and contact interactions. Run `npm run check:ui` with Chrome installed.
- `.github/workflows/deploy.yml`: tests, builds, and deploys the generated site to GitHub Pages.

The previous page, including its uncommitted edits and original project URLs, is preserved locally in `backups/index.before-redesign.html`. Backups are ignored by Git and excluded from the deployment.

WebGL and PC have separate sections. No individual titles for those platforms were present in the supplied portfolio, so their empty states are explicit. Game Dice was removed from the biography and employment history; existing project descriptions remain intact.

## GitHub Pages deployment

In the repository settings, choose **Pages → Build and deployment → GitHub Actions**. Push these changes to `main` or `master`, or run the deployment workflow manually. If your default branch has a different name, change the workflow trigger first.

Asset URLs are relative, so both a repository subpath and a root/custom-domain deployment work. The backend is deployed separately; GitHub Pages never receives Gmail credentials.

## Activate the Gmail contact form

The contact inbox is `skipperprojects153@gmail.com`, configured as `GMAIL_ADDRESS` in `worker/wrangler.jsonc`. Authorize this same Gmail account for the OAuth credentials below. If an existing deployment has a `GMAIL_ADDRESS` secret, remove that old secret before deploying the new variable. The frontend intentionally starts disabled. No message is reported as sent until Gmail accepts it. These steps require access to your Cloudflare and Google accounts and have not been completed automatically.

1. Create a Cloudflare Turnstile widget for your actual portfolio hostname. Keep the public site key and the private secret key separate.
2. Set `ALLOWED_ORIGIN` and `TURNSTILE_HOSTNAME` in `worker/wrangler.jsonc` to the real deployment origin and hostname. The existing `45otten.github.io` values are inferred from the old portfolio's GitHub profile and must be confirmed. An origin contains only scheme and hostname, not a repository path or trailing slash.
3. In your Google Cloud project, enable the Gmail API and create an OAuth web client. Authorize your Gmail account with **only** the `https://www.googleapis.com/auth/gmail.send` scope and offline access. Obtain a refresh token using your own client credentials. Google OAuth Playground can be used with its “Use your own OAuth credentials” setting and its redirect URI registered on your client. Do not put any of these secrets in the frontend or commit them. A Google OAuth app left in external Testing mode may issue refresh tokens that expire after seven days; configure its publishing status appropriately for ongoing use.
4. Sign into Wrangler locally using `npx wrangler login`. Add each secret interactively using the command below, replacing `SECRET_NAME` with each listed name:

   ```sh
   npx wrangler secret put SECRET_NAME --config worker/wrangler.jsonc
   ```

   Required secrets:
   - `TURNSTILE_SECRET`
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REFRESH_TOKEN`
   - `RATE_LIMIT_SECRET`: a random secret of at least 32 bytes, used to HMAC IP addresses and sender identifiers.

5. Deploy the Worker using `npm run deploy:worker`. If Wrangler asks to create the named Worker when setting its first secret, allow it; the deploy command uploads the code and Durable Object migration.
6. Put the Worker's HTTPS URL ending in `/contact` and the **public** Turnstile site key into `public/site-config.json`. Rebuild and deploy the GitHub site.
7. From the deployed portfolio, complete verification and send one test message. Confirm it arrives in Gmail and that replying targets the visitor. Try a duplicate and confirm it is refused. Provider credentials and real delivery cannot be verified by the local mocked tests.

Cloudflare Durable Objects are required for durable, atomic quotas. Confirm availability and billing in your account before deployment. Keep the Worker behind Cloudflare so `CF-Connecting-IP` is supplied by its edge.

## Email protections

- Exact-origin allowlist, JSON-only POST endpoint, bounded 16 KiB request body.
- Server-side field limits, control-character rejection, honeypot.
- Server-side Turnstile verification, including the expected hostname and action.
- Persistent atomic quotas: 10 attempts/IP/hour, 200 total attempts/hour, 3 sends/IP/hour, 3 sends/sender/hour, and 30 total sends per rolling 24-hour window.
- Identical sender/message pairs are suppressed for 10 minutes. Failed provider attempts also consume send quota to limit retries during outages.
- Fixed recipient and subject, validated Reply-To, UTF-8 plain-text messages. There is no arbitrary-recipient email relay and no automatic email sent to visitors.
- Gmail credentials exist only as Worker secrets. Rate-limit storage contains keyed hashes and expiry counters, not raw messages or addresses. Expired buckets are periodically removed.
- Provider timeouts and errors fail closed and never return secret values or false success.

These controls substantially reduce spam, but cannot guarantee zero spam or prevent a determined attacker from exhausting the shared quota. CORS/origin checks are an additional browser control, not authentication. Turnstile and server-side quotas are the abuse controls. If a request times out after Gmail accepts it, delivery may be ambiguous; wait before retrying and check the inbox.
