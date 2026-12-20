"use client";

import { useEffect, useState } from "react";
import { Plus, Printer, Trash2, CheckCircle2, Wifi, Usb, Bluetooth } from "lucide-react";
import { localDb, type LocalPrinter } from "../lib/localDb";
import { buildCounterBillBytes } from "../lib/escpos";

type OsPrinter = { name: string; displayName?: string; isDefault?: boolean };

export function PrinterSettingsPage() {
  const [printers, setPrinters] = useState<LocalPrinter[]>([]);
  const [osPrinters, setOsPrinters] = useState<OsPrinter[]>([]);
  const [status, setStatus] = useState("");
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add-printer form state
  const [name, setName] = useState("");
  const [fn, setFn] = useState<LocalPrinter["function"]>("Counter");
  const [connectionType, setConnectionType] = useState<LocalPrinter["connectionType"]>("wifi");
  const [host, setHost] = useState("192.168.1.200");
  const [port, setPort] = useState("9100");
  const [queueName, setQueueName] = useState("");
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);

  async function loadAll() {
    const saved = await localDb.printers.toArray();
    setPrinters(saved);

    const desktop = window.sarvaDesktop as any;
    if (desktop?.listOsPrinters) {
      try {
        const list = await desktop.listOsPrinters();
        setOsPrinters(Array.isArray(list) ? list : []);
      } catch {
        // Ignore if OS printer enumeration is unavailable
      }
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleAddPrinter(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setStatus("Enter a printer name.");
      return;
    }
    if (connectionType === "wifi" && !host.trim()) {
      setStatus("Enter the Wi-Fi / LAN printer IP address.");
      return;
    }
    if (connectionType !== "wifi" && !queueName.trim()) {
      setStatus("Select or enter the OS printer queue name.");
      return;
    }

    const item: LocalPrinter = {
      id: `prt-${crypto.randomUUID()}`,
      name: name.trim(),
      function: fn,
      connectionType,
      host: connectionType === "wifi" ? host.trim() : undefined,
      port: connectionType === "wifi" ? Number(port) || 9100 : undefined,
      queueName: connectionType !== "wifi" ? queueName.trim() : undefined,
      paperWidth,
      enabled: true,
    };

    await localDb.printers.put(item);
    setName("");
    setStatus(`Added printer "${item.name}".`);
    await loadAll();
  }

  async function handleToggle(printer: LocalPrinter) {
    await localDb.printers.put({ ...printer, enabled: !printer.enabled });
    await loadAll();
  }

  async function handleDelete(id: string) {
    await localDb.printers.delete(id);
    setStatus("Printer removed.");
    await loadAll();
  }

  async function handleTestPrint(printer: LocalPrinter) {
    setTestingId(printer.id);
    setStatus("");
    try {
      const desktop = window.sarvaDesktop as any;
      const sampleBytes = buildCounterBillBytes(
        {
          id: "branch-default",
          name: "SarvaOS Test Print",
          upiCurrency: "INR",
          autoPrintBill: false,
          autoPrintKOT: false,
          tokenDate: "2026-12-20",
          lastTokenNumber: 1,
        },
        {
          id: "test-order",
          tokenNumber: 1,
          branchId: "test",
          customerName: "Test Customer",
          customerPhone: "9999999999",
          whatsappOptIn: false,
          items: [
            {
              productId: "pbm-1",
              name: "Paneer Butter Masala",
              quantity: 1,
              unitPrice: 260,
              total: 260,
            },
          ],
          subtotal: 260,
          discountPercent: 0,
          discountAmount: 0,
          taxAmount: 0,
          grandTotal: 260,
          paymentMode: "CASH",
          status: "SETTLED",
          syncStatus: "SYNCED",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        printer.paperWidth === 58 ? 32 : 42
      );

      if (printer.connectionType === "wifi") {
        if (!desktop?.printRawWifi) throw new Error("Wi-Fi printing requires Electron desktop app.");
        await desktop.printRawWifi({
          host: printer.host,
          port: printer.port || 9100,
          bytes: sampleBytes,
        });
      } else {
        if (!desktop?.printOsSilent) throw new Error("Silent OS printing requires Electron desktop app.");
        const html = `<pre style="font-family:monospace;font-size:12px;">${new TextDecoder().decode(
          new Uint8Array(sampleBytes)
        )}</pre>`;
        await desktop.printOsSilent({ deviceName: printer.queueName, html });
      }
      setStatus(`Test print sent to "${printer.name}".`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Test print failed.");
    } finally {
      setTestingId(null);
    }
  }

  return (
    <div className="page-stack space-y-5">
      <div className="page-panel">
        <span className="eyebrow">HARDWARE & THERMAL PRINTING</span>
        <h3 className="mt-1 text-lg font-bold">Add a Printer</h3>
        <p className="muted-note mb-4">
          Configure Wired (USB), Wi-Fi/LAN (TCP port 9100), or paired Bluetooth thermal printers.
        </p>

        <form onSubmit={handleAddPrinter} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-semibold">
            PRINTER NAME
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Counter 80mm"
              className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"
            />
          </label>

          <label className="text-xs font-semibold">
            ROLE / ASSIGNMENT
            <select
              value={fn}
              onChange={(e) => setFn(e.target.value as LocalPrinter["function"])}
              className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm"
            >
              <option value="Counter">Counter (Bills)</option>
              <option value="KOT">KOT (Kitchen Tickets)</option>
              <option value="Kitchen">Kitchen (Fallback)</option>
            </select>
          </label>

          <label className="text-xs font-semibold">
            CONNECTION TYPE
            <select
              value={connectionType}
              onChange={(e) =>
                setConnectionType(e.target.value as LocalPrinter["connectionType"])
              }
              className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm"
            >
              <option value="wifi">Wi-Fi / LAN (IP : 9100)</option>
              <option value="wired">Wired (USB / OS Queue)</option>
              <option value="bluetooth">Bluetooth (Paired OS Queue)</option>
            </select>
          </label>

          {connectionType === "wifi" ? (
            <>
              <label className="text-xs font-semibold">
                PRINTER IP ADDRESS
                <input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.1.200"
                  className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-semibold">
                PORT
                <input
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="9100"
                  className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"
                />
              </label>
            </>
          ) : (
            <label className="text-xs font-semibold sm:col-span-2">
              WINDOWS / OS PRINTER QUEUE
              {osPrinters.length > 0 ? (
                <select
                  value={queueName}
                  onChange={(e) => setQueueName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select installed printer…</option>
                  {osPrinters.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName || p.name} {p.isDefault ? "(Default)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={queueName}
                  onChange={(e) => setQueueName(e.target.value)}
                  placeholder="Exact OS printer name"
                  className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm"
                />
              )}
            </label>
          )}

          <label className="text-xs font-semibold">
            PAPER WIDTH
            <select
              value={paperWidth}
              onChange={(e) => setPaperWidth(Number(e.target.value) as 58 | 80)}
              className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm"
            >
              <option value={80}>80mm (42 chars)</option>
              <option value={58}>58mm (32 chars)</option>
            </select>
          </label>

          <div className="flex items-end sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              className="btn-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold"
            >
              <Plus size={16} /> Save Printer
            </button>
          </div>
        </form>

        {status && (
          <p className="mt-3 rounded-lg bg-black/5 p-2.5 text-xs font-medium">
            {status}
          </p>
        )}
      </div>

      <div className="page-panel">
        <h3 className="mb-3 text-base font-bold">Configured Printers ({printers.length})</h3>
        {printers.length === 0 ? (
          <p className="muted-note">No printers added yet.</p>
        ) : (
          <div className="space-y-2">
            {printers.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 p-3"
              >
                <div className="flex items-center gap-3">
                  <div className="grid h-9 w-9 place-items-center rounded-lg bg-black/5">
                    {p.connectionType === "wifi" ? (
                      <Wifi size={16} />
                    ) : p.connectionType === "bluetooth" ? (
                      <Bluetooth size={16} />
                    ) : (
                      <Usb size={16} />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-bold">
                      {p.name}{" "}
                      <span className="ml-1 rounded bg-black/5 px-1.5 py-0.5 text-[10px] uppercase">
                        {p.function}
                      </span>
                    </p>
                    <p className="text-xs text-black/55">
                      {p.connectionType === "wifi"
                        ? `${p.host}:${p.port || 9100}`
                        : p.queueName}{" "}
                      · {p.paperWidth}mm
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(p)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      p.enabled
                        ? "border-green-600/30 bg-green-50 text-green-700"
                        : "border-black/10 text-black/50"
                    }`}
                  >
                    {p.enabled ? (
                      <span className="flex items-center gap-1">
                        <CheckCircle2 size={13} /> Enabled
                      </span>
                    ) : (
                      "Disabled"
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={testingId === p.id}
                    onClick={() => handleTestPrint(p)}
                    className="btn-secondary flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Printer size={13} />
                    {testingId === p.id ? "Sending…" : "Test Print"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id)}
                    aria-label={`Delete ${p.name}`}
                    className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}