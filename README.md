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
