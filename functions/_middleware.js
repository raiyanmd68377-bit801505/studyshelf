const GA_MEASUREMENT_ID = "G-B6NS5KJ8ZZ";
const ADSENSE_PUBLISHER_ID = "ca-pub-9989604584579669";
const PRODUCTION_HOST = "studyshelf-8el.pages.dev";

// Inject GA4 only into public production HTML pages.
// Keeping this in one global Pages middleware avoids duplicate tags across
// the site's many standalone HTML pages.
export async function onRequest(context) {
  const response = await context.next();
  const requestUrl = new URL(context.request.url);
  const contentType = response.headers.get("content-type") || "";

  if (requestUrl.hostname !== PRODUCTION_HOST) return response;
  if (!contentType.toLowerCase().includes("text/html")) return response;
  if (requestUrl.pathname.startsWith("/live-admin")) return response;
  if (requestUrl.searchParams.get("view") === "admin") return response;

  // Keep only non-sensitive, useful page context in GA4 page_location.
  // In particular, do not send arbitrary query parameters such as email,
  // OAuth codes, tokens, or other user-provided values to Analytics.
  const safeParams = new URLSearchParams();
  const allowedParams = [
    "chapter",
    "subject",
    "test",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
  ];

  for (const key of allowedParams) {
    for (const value of requestUrl.searchParams.getAll(key)) {
      safeParams.append(key, value);
    }
  }

  const query = safeParams.toString();
  const pageLocation = `${requestUrl.origin}${requestUrl.pathname}${query ? `?${query}` : ""}`;

  const googleTag = `
    <!-- Google tag (gtag.js) -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', '${GA_MEASUREMENT_ID}', {
        page_location: ${JSON.stringify(pageLocation)}
      });
    </script>
  `;

  // AdSense site-verification loader. Auto ads remain disabled in the
  // AdSense account; this snippet alone does not create ad placements.
  const adsenseTag = `
    <script async
      src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_PUBLISHER_ID}"
      crossorigin="anonymous"></script>
  `;

  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.prepend(googleTag + adsenseTag, { html: true });
      },
    })
    .transform(response);
}
