// Serves the RSS feed directly (200, no redirect) at short URLs like /rss.xml, so feed readers
// that don't follow redirects — or that sniff the first response — still get XML.
interface Env {
  API: { fetch(request: Request): Promise<Response> };
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const url = new URL(context.request.url);
  url.pathname = '/api/rss.xml';
  return context.env.API.fetch(new Request(url, context.request));
}
