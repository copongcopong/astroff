import { sseBroadcast } from '../../lib/sse-broadcast';

export const prerender = false;

export async function GET({ request }: { request: Request }) {
  const url = new URL(request.url);
  const docName = url.searchParams.get('documentName') || 'default';

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`event: connected\ndata: ${JSON.stringify({ documentName: docName })}\n\n`));

      const channel = `doc:${docName}`;
      const handler = () => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(`event: update\ndata: ${JSON.stringify({ documentName: docName, ts: Date.now() })}\n\n`)); } catch {}
      };

      sseBroadcast.on(channel, handler);

      const keepAlive = setInterval(() => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(': keepalive\n\n')); } catch {}
      }, 15000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        sseBroadcast.off(channel, handler);
        clearInterval(keepAlive);
        try { controller.close(); } catch {}
      };

      request.signal.addEventListener('abort', cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
