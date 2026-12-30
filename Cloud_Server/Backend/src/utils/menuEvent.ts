import type { Response } from "express";

export type MenuEventType = "menu:availability" | "menu:refresh";

export interface MenuAvailabilityPayload {
  menuId: string;
  restaurantId: string;
  branchId: string;
  itemId: string;
  isAvailable: boolean;
  updatedAt: string;
}

interface Subscriber {
  res: Response;
  restaurantId: string;
  branchId?: string;
  heartbeatId: ReturnType<typeof setInterval>;
}

const subscribers = new Set<Subscriber>();

function writeSse(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export function subscribeMenuEvents(params: {
  req: { on: (event: "close", cb: () => void) => void };
  res: Response;
  restaurantId: string;
  branchId?: string;
}) {
  const { req, res, restaurantId, branchId } = params;

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof (res as any).flushHeaders === "function") {
    (res as any).flushHeaders();
  }

  const heartbeatId = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      cleanup();
    }
  }, 25_000);

  const sub: Subscriber = {
    res,
    restaurantId: String(restaurantId),
    branchId: branchId ? String(branchId) : undefined,
    heartbeatId,
  };

  subscribers.add(sub);
  writeSse(res, "connected", {
    restaurantId: sub.restaurantId,
    branchId: sub.branchId ?? null,
    timestamp: new Date().toISOString(),
  });

  function cleanup() {
    clearInterval(heartbeatId);
    subscribers.delete(sub);
  }

  req.on("close", cleanup);
}

export function broadcastMenuEvent(
  event: MenuEventType,
  payload: MenuAvailabilityPayload
) {
  const targetRestaurantId = String(payload.restaurantId);
  const targetBranchId = String(payload.branchId);

  for (const sub of subscribers) {
    if (sub.restaurantId !== targetRestaurantId) continue;
    if (sub.branchId && sub.branchId !== targetBranchId) continue;

    try {
      writeSse(sub.res, event, payload);
    } catch {
      clearInterval(sub.heartbeatId);
      subscribers.delete(sub);
    }
  }
}