import { Response } from "express";

// Map<ownerId, Set<Response>> so events are strictly isolated per owner
const clientsByOwner = new Map<string, Set<Response>>();

export function addOwnerEventClient(ownerId: string, res: Response) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  if (!clientsByOwner.has(ownerId)) {
    clientsByOwner.set(ownerId, new Set());
  }
  const ownerClients = clientsByOwner.get(ownerId)!;
  ownerClients.add(res);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(": keep-alive\n\n");
  }, 25000);

  res.on("close", () => {
    clearInterval(keepAlive);
    ownerClients.delete(res);
    if (ownerClients.size === 0) {
      clientsByOwner.delete(ownerId);
    }
  });
}

export function broadcastToOwner(
  ownerId: string,
  event: string,
  payload: unknown
) {
  const ownerClients = clientsByOwner.get(String(ownerId));
  if (!ownerClients || ownerClients.size === 0) return;

  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of ownerClients) {
    res.write(message);
  }
}