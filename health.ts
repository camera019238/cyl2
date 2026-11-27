export async function onRequestGet(context: { env: { GEMINI_API_KEY?: string } }): Promise<Response> {
  return Response.json(
    {
      ok: true,
      app: 'Cifras y Letras TV',
      runtime: 'cloudflare-pages-functions',
      geminiConfigured: Boolean(context.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
