const SOURCE_PDF_URL = "https://www.dropbox.com/scl/fi/82w63pytnrie36d0p9oui/StudyShelf_Science_Scan_Clean.pdf?rlkey=exisneys0gy0mutf5nc3reetx&dl=1";

export async function onRequest({ request }) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method not allowed", { status: 405, headers: { "Allow": "GET, HEAD" } });
  }

  const upstreamHeaders = new Headers();
  const range = request.headers.get("Range");
  const ifRange = request.headers.get("If-Range");
  if (range) upstreamHeaders.set("Range", range);
  if (ifRange) upstreamHeaders.set("If-Range", ifRange);

  try {
    const upstream = await fetch(SOURCE_PDF_URL, {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "follow"
    });

    if (!upstream.ok && upstream.status !== 206) {
      return new Response("Science PDF is temporarily unavailable.", {
        status: 502,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    const headers = new Headers({
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="StudyShelf-Science-Chapter.pdf"',
      "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": upstream.headers.get("Accept-Ranges") || "bytes"
    });

    for (const name of ["Content-Length", "Content-Range", "ETag", "Last-Modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }

    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers
    });
  } catch {
    return new Response("Science PDF could not be reached.", {
      status: 502,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}
