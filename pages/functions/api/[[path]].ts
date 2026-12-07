// Same-origin proxy from tehcman.pages.dev/api/* to the tehcman-api Worker via service binding.
// Preserves cookies, Origin, CF-Connecting-IP, streaming bodies and WebSocket upgrades (/api/live).
interface Env {
  API: { fetch(request: Request): Promise<Response> };
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  return context.env.API.fetch(context.request);
}
