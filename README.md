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
