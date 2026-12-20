import { Response } from "express";

const clients = new Set<Response>();

export function addAdminEventClient(res: Response) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // Send an initial ping so the client knows it's connected
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  clients.add(res);

  // Keep-alive comment every 25s so proxies/load balancers don't drop the connection
  const keepAlive = setInterval(() => {
    res.write(": keep-alive\n\n");
  }, 25000);

  res.on("close", () => {
    clearInterval(keepAlive);
    clients.delete(res);
  });
}

export function broadcastAdminEvent(event: string, payload: unknown) {
  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    client.write(message);
  }
}