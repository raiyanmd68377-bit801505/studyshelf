export async function onRequest({ request }) {
  const message = "This combined Science scan was withdrawn because it was incomplete. Open an individual chapter PDF from the StudyShelf Science library instead.";
  return new Response(request.method === "HEAD" ? null : message, {
    status: 410,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Allow": "GET, HEAD"
    }
  });
}
