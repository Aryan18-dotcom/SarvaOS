export interface LowStockAlertItem {
  id: string;
  kind: "RAW" | "PREP";
  name: string;
  quantity: number;
  unit: string;
  lowStockThreshold: number;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

export async function sendLowStockSystemNotification(
  alerts: LowStockAlertItem[]
) {
  if (!alerts.length) return;
  const allowed = await ensureNotificationPermission();
  if (!allowed) return;

  const title =
    alerts.length === 1
      ? `Low Stock Alert: ${alerts[0].name}`
      : `Low Stock Alert (${alerts.length} items)`;

  const body = alerts
    .slice(0, 4)
    .map(
      (a) =>
        `${a.name}: ${a.quantity} ${a.unit} left (limit: ${a.lowStockThreshold} ${a.unit})`
    )
    .join("\n");

  const extra = alerts.length > 4 ? `\n+${alerts.length - 4} more item(s)` : "";

  // Optional: if you later expose an Electron IPC native notifier, prefer it
  const desktop = window.sarvaDesktop as any;
  if (typeof desktop?.showSystemNotification === "function") {
    desktop.showSystemNotification({ title, body: body + extra });
    return;
  }

  new Notification(title, {
    body: body + extra,
    silent: false,
  });
}