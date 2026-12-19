# StudyShelf

StudyShelf is an independent student resource website. The first release is a responsive static site with a resource shelf, search/filter interactions, an About page, an initial Privacy notice and Terms page.

## Current status

- [x] Responsive landing page
- [x] Resource cards and client-side search
- [x] Category filters
- [x] About, Privacy and Terms pages
- [x] Custom 404 page
- [x] Basic security headers
- [ ] Add the authorised Class 9 PDF after the file and public redistribution permission are confirmed
- [ ] Verify publisher attribution wording
- [x] Connect Cloudflare Pages and receive a successful deployment
- [ ] Add advertising only after policy review and publisher approval

## Hosting

The site is deployed on Cloudflare Pages at https://studyshelf-8el.pages.dev/ (static HTML). GitHub is the source repository; new commits to `main` trigger automatic deployments. Build settings:

- Production branch: `main`
- Framework preset: `None`
- Build command: leave blank
- Build output directory: `.` (repository root)

Cloudflare Pages currently documents a 25 MiB maximum size for one site asset. For a larger authorised PDF, use object storage such as Cloudflare R2 rather than putting the file into the Pages deployment.

## Important publishing notes

- Do not upload a third-party PDF unless written permission explicitly allows public web hosting and downloading.
- Keep the publisher's required attribution and any licence/permission notice with the resource.
- No ad network is connected in this first release. Advertising requires a policy review and the relevant publisher approval.
- The site is independent and does not claim affiliation with any school, publisher, board or coaching organisation.

## Files

- `index.html` — home page and resource library
- `styles.css` — responsive design
- `app.js` — client-side filtering and mobile navigation
- `about.html`, `privacy.html`, `terms.html` — supporting pages
- `404.html` — not-found page
- `_headers` — response headers for Cloudflare Pages

## Search engine visibility

The homepage includes a descriptive title and meta description, canonical URL, Open Graph/Twitter metadata, and WebSite structured data. The site also provides:

- `/robots.txt` — allows public crawling and points crawlers to the sitemap
- `/sitemap.xml` — lists the canonical public pages
- A custom 404 page marked `noindex`

These steps help search engines discover and understand the site, but they do not guarantee indexing, ranking, or a particular search position.

### Owner setup still required

1. Add `https://studyshelf-8el.pages.dev/` as a URL-prefix property in Google Search Console.
2. Complete ownership verification using the HTML-tag method. Add the verification meta tag Google provides to the homepage head, then click Verify in Search Console.
3. In Search Console, open Sitemaps and submit `sitemap.xml`.
4. Use URL Inspection for the homepage and request indexing if Google offers that option.
5. Check the indexing and performance reports later. New sites can take time to appear, and submitting a sitemap does not guarantee indexing.

Never share Google account passwords or one-time codes. A Search Console verification token is okay to add to the site's public HTML head, but keep account login details private.

## Analytics

Cloudflare Web Analytics has been enabled for this Pages project. The beacon is automatically added by Cloudflare on the next deployment. After deployment, visit the public site and verify that visits and page views begin appearing in the Cloudflare Web Analytics dashboard.


## EVIL AI accounts and saved chats

EVIL AI account sign-in is prepared but remains **disabled by default**. Do not enable public student registration until a parent/guardian has reviewed the privacy notice and the child-account consent process.

The account system supports Google Identity Services, Sign in with Apple JS and X OAuth 2.0 Authorization Code with PKCE when each provider is configured. Provider identities are mapped to internal user IDs through the D1 `auth_identities` table. Google and Apple identity tokens are verified server-side; X codes are exchanged server-side and the X profile is fetched with a short-lived token. Session cookies are HTTP-only, Secure and SameSite=Lax. Chats are stored per internal user ID; the AI endpoint checks chat ownership on every request. Users can sign out or delete their account and saved chats.

### One-time Cloudflare setup

1. Create a Cloudflare D1 database for StudyShelf.
2. Run the SQL in \`migrations/0001_evil_ai_accounts.sql\` against that database.
3. In Cloudflare Pages → StudyShelf → Settings → Bindings, add a D1 database binding named \`EVIL_DB\` and select the database. Redeploy after adding the binding.
4. Create a Google OAuth web client for the exact origin \`https://studyshelf-8el.pages.dev\`. Add that origin to its authorised JavaScript origins.
5. In Cloudflare Pages → Settings → Variables and Secrets, add:
   - \`GOOGLE_CLIENT_ID\` — the public OAuth web client ID (also used by the server to check the token audience).
   - \`SESSION_SECRET\` — a randomly generated secret of at least 32 characters. Store it only in Cloudflare secrets, never in GitHub.
   - \`ACCOUNTS_ENABLED\` — leave unset/false until the privacy and guardian review is complete; set to \`true\` only after all setup is verified.
6. Redeploy. Test with an adult-owned test Google account first. Confirm one account cannot read another account's chats and that account deletion removes the corresponding D1 records.

Never commit Google client secrets, session secrets, access tokens, or user chat data. The Google client ID is not a password, but the server must still validate every ID token. Keep public sign-up disabled until the adult owner has reviewed applicable child-data requirements and a suitable verifiable parental-consent process is ready.


### Student account and child-data safeguard

StudyShelf is aimed at school learners, including people under 18. Do not set \`ACCOUNTS_ENABLED=true\` for public student registration based only on a checkbox or an ordinary Google sign-in. India's Digital Personal Data Protection Rules, 2025 schedule Rule 10 (verifiable parental consent for processing a child's personal data) to take effect 18 months after publication on 13 November 2025. Before opening student accounts, the adult responsible for the service must review the current law and implement an appropriate verifiable parental-consent and age-check process. See the [official Gazette of India notification](https://egazette.gov.in/WriteReadData/2025/267650.pdf).


### Social sign-in provider setup

The EVIL AI sign-in screen includes Google, Apple and X options. A provider stays inactive until its credentials are configured, and all account creation remains disabled unless \`ACCOUNTS_ENABLED=true\` is set after adult/guardian privacy review.

- **Google:** set \`GOOGLE_CLIENT_ID\` in Cloudflare Pages secrets/variables. Add \`https://studyshelf-8el.pages.dev\` as an authorised JavaScript origin in Google Cloud.
- **Apple:** create a Sign in with Apple Services ID in an Apple Developer account, enable it for web authentication, register the domain \`studyshelf-8el.pages.dev\`, and register the return URL \`https://studyshelf-8el.pages.dev/evil-ai/\`. Set the Services ID as \`APPLE_CLIENT_ID\`.
- **X:** configure OAuth 2.0 Authorization Code with PKCE in an X developer app, allow the \`users.read\` scope, and register the exact callback URL \`https://studyshelf-8el.pages.dev/api/auth/x/callback\`. Set \`X_CLIENT_ID\`; for a confidential Web App, set \`X_CLIENT_SECRET\` as a Cloudflare secret. Set \`X_REDIRECT_URI\` to the same exact callback URL.

Before turning on public registration, run \`migrations/0002_social_auth_identities.sql\` against the D1 database. Never put client secrets or private keys in GitHub. Provider accounts are not automatically merged by matching email addresses.
