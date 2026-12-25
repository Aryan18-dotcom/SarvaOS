"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Printer,
  Trash2,
  CheckCircle2,
  Wifi,
  Usb,
  Bluetooth,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { localDb, type LocalBranchSettings, type LocalPrinter, } from "../lib/localDb";
import {
  buildCounterBillBytes,
  buildCounterBillHtml,
} from "../lib/escpos";

type DiscoveredDevice = {
  id: string;
  label: string;
  subtitle: string;
  connectionType: LocalPrinter["connectionType"];
  host?: string;
  port?: number;
  queueName?: string;
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.04em",
  color: "rgba(0,0,0,0.65)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.16)",
  background: "#fff",
  fontSize: 13,
  fontWeight: 500,
  color: "#111827",
  boxSizing: "border-box",
};

export function PrinterSettingsPage() {
  const [printers, setPrinters] = useState<LocalPrinter[]>([]);
  const [discovered, setDiscovered] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState("");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);

  // Add-printer form state
  const [name, setName] = useState("");
  const [fn, setFn] = useState<LocalPrinter["function"]>("Counter");
  const [connectionType, setConnectionType] =
    useState<LocalPrinter["connectionType"]>("wifi");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("9100");
  const [queueName, setQueueName] = useState("");
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);

  const loadSaved = useCallback(async () => {
    const saved = await localDb.printers.toArray();
    setPrinters(saved);
  }, []);

  const scanDevices = useCallback(
    async (type: LocalPrinter["connectionType"]) => {
      setScanning(true);
      setDiscovered([]);
      setStatus("");
      const desktop = window.sarvaDesktop as any;

      try {
        if (type === "wifi") {
          if (!desktop?.scanWifiPrinters) {
            setStatus("Live Wi-Fi scanning requires the Electron desktop app.");
            return;
          }
          const found = await desktop.scanWifiPrinters(Number(port) || 9100);
          const list: DiscoveredDevice[] = (Array.isArray(found) ? found : []).map(
            (p: any) => ({
              id: `wifi:${p.host}:${p.port}`,
              label: p.name || `Network Printer (${p.host})`,
              subtitle: `TCP ${p.host}:${p.port}`,
              connectionType: "wifi",
              host: p.host,
              port: p.port || 9100,
            })
          );
          setDiscovered(list);
          setStatus(
            list.length > 0
              ? `Found ${list.length} Wi-Fi / LAN printer(s). Click one to select it.`
              : "No Wi-Fi printers found on port 9100. Make sure the printer is powered on and on the same Wi-Fi."
          );
        } else if (type === "wired") {
          const fnScan = desktop?.scanWiredPrinters || desktop?.listOsPrinters;
          if (!fnScan) {
            setStatus("Live USB printer scanning requires the Electron desktop app.");
            return;
          }
          const found = await fnScan();
          const list: DiscoveredDevice[] = (Array.isArray(found) ? found : []).map(
            (p: any) => ({
              id: `wired:${p.name}`,
              label: p.displayName || p.name,
              subtitle: p.isDefault ? "Default OS Printer" : "USB / OS Queue",
              connectionType: "wired",
              queueName: p.name,
            })
          );
          setDiscovered(list);
          setStatus(
            list.length > 0
              ? `Found ${list.length} attached/installed printer(s). Click one to select it.`
              : "No USB or OS printers detected."
          );
        } else {
          if (!desktop?.scanBluetoothPrinters) {
            setStatus("Live Bluetooth scanning requires the Electron desktop app.");
            return;
          }
          const found = await desktop.scanBluetoothPrinters();
          const list: DiscoveredDevice[] = (Array.isArray(found) ? found : []).map(
            (d: any) => ({
              id: `bt:${d.id || d.name}`,
              label: d.name,
              subtitle: "Paired Bluetooth Device",
              connectionType: "bluetooth",
              queueName: d.name,
            })
          );
          setDiscovered(list);
          setStatus(
            list.length > 0
              ? `Found ${list.length} Bluetooth device(s). Click one to select it.`
              : "No paired Bluetooth devices found. Pair your printer in Windows Bluetooth settings first, then Rescan."
          );
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Device scan failed.");
      } finally {
        setScanning(false);
      }
    },
    [port]
  );

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  // Auto-scan whenever connectionType changes
  useEffect(() => {
    void scanDevices(connectionType);
  }, [connectionType, scanDevices]);

  function selectDiscovered(device: DiscoveredDevice) {
    setName(device.label);
    if (device.connectionType === "wifi") {
      setHost(device.host || "");
      setPort(String(device.port || 9100));
      setQueueName("");
    } else {
      setQueueName(device.queueName || device.label);
      setHost("");
    }
    setStatus(`Selected "${device.label}". Choose role & click Save Printer.`);
  }

  async function handleAddPrinter(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setStatus("Select a detected device or enter a printer name.");
      return;
    }
    if (connectionType === "wifi" && !host.trim()) {
      setStatus("Select a Wi-Fi printer from the scan results or enter its IP.");
      return;
    }
    if (connectionType !== "wifi" && !queueName.trim()) {
      setStatus("Select a USB/Bluetooth device from the scan results.");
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
    setHost("");
    setQueueName("");
    setStatus(`Saved printer "${item.name}".`);
    await loadSaved();
  }

  async function handleToggle(printer: LocalPrinter) {
    await localDb.printers.put({ ...printer, enabled: !printer.enabled });
    await loadSaved();
  }

  async function handleDelete(id: string) {
    await localDb.printers.delete(id);
    setStatus("Printer removed.");
    await loadSaved();
  }

  async function handleTestPrint(printer: LocalPrinter) {
    setTestingId(printer.id);
    setStatus("");
    try {
      const desktop = window.sarvaDesktop as any;
      const sampleBranch: LocalBranchSettings = {
        id: "branch-default",
        name: "SarvaOS Test Print",
        upiCurrency: "INR",
        autoPrintBill: false,
        autoPrintKOT: false,
        tokenDate: "2026-12-22",
        lastTokenNumber: 1,
      };
      const sampleOrder = {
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
            specialNote: "Less spicy, Jain",
          },
        ],
        subtotal: 260,
        discountPercent: 0,
        discountAmount: 0,
        taxAmount: 0,
        grandTotal: 260,
        paymentMode: "CASH" as const,
        status: "SETTLED" as const,
        syncStatus: "SYNCED" as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        notes: "Fast, Owner's Friend",
      };

      if (printer.connectionType === "wifi") {
        if (!desktop?.printRawWifi) {
          throw new Error("Wi-Fi printing requires Electron desktop app.");
        }
        const sampleBytes = buildCounterBillBytes(
          sampleBranch,
          sampleOrder,
          printer.paperWidth === 58 ? 32 : 42
        );
        await desktop.printRawWifi({
          host: printer.host,
          port: printer.port || 9100,
          bytes: sampleBytes,
        });
      } else {
        if (!desktop?.printOsSilent) {
          throw new Error("Silent OS printing requires Electron desktop app.");
        }
        const html = buildCounterBillHtml(
          sampleBranch,
          sampleOrder,
          printer.paperWidth
        );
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
    <div className="page-stack" style={{ display: "grid", gap: 20 }}>
      <div className="page-panel">
        {/* Header */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <span className="eyebrow">HARDWARE &amp; THERMAL PRINTING</span>
            <h3 style={{ margin: "4px 0 4px", fontSize: 18, fontWeight: 700 }}>
              Add a Printer
            </h3>
            <p className="muted-note" style={{ margin: 0 }}>
              Automatically detects live Wi-Fi, USB, and paired Bluetooth devices.
            </p>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={() => void scanDevices(connectionType)}
            className="btn-secondary"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 14px",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {scanning ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            {scanning ? "Scanning…" : "Rescan Devices"}
          </button>
        </div>

        {/* Connection Type Tabs */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            marginTop: 18,
          }}
        >
          {(
            [
              { key: "wifi", label: "Wi-Fi / LAN", icon: Wifi },
              { key: "wired", label: "Wired (USB)", icon: Usb },
              { key: "bluetooth", label: "Bluetooth", icon: Bluetooth },
            ] as const
          ).map(({ key, label, icon: Icon }) => {
            const active = connectionType === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setConnectionType(key)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "9px 14px",
                  borderRadius: 8,
                  border: active
                    ? "1px solid #163029"
                    : "1px solid rgba(0,0,0,0.15)",
                  background: active ? "#163029" : "#fff",
                  color: active ? "#fff" : "rgba(0,0,0,0.75)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <Icon size={14} /> {label}
              </button>
            );
          })}
        </div>

        {/* Live Discovered Devices */}
        <div
          style={{
            marginTop: 16,
            padding: 14,
            borderRadius: 12,
            border: "1px solid rgba(0,0,0,0.1)",
            background: "rgba(0,0,0,0.02)",
          }}
        >
          <p
            style={{
              margin: "0 0 10px",
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "rgba(0,0,0,0.55)",
            }}
          >
            Live Detected Devices ({discovered.length})
          </p>

          {scanning ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 0",
                fontSize: 12,
                color: "rgba(0,0,0,0.6)",
              }}
            >
              <Loader2 size={14} className="animate-spin" />
              Scanning for {connectionType} printers…
            </div>
          ) : discovered.length === 0 ? (
            <p
              style={{
                margin: "4px 0",
                fontSize: 12,
                color: "rgba(0,0,0,0.55)",
              }}
            >
              No devices detected yet. Click <b>Rescan Devices</b> or use manual
              entry below.
            </p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: 10,
              }}
            >
              {discovered.map((d) => {
                const selected =
                  d.connectionType === "wifi"
                    ? host === d.host && String(port) === String(d.port)
                    : queueName === d.queueName;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => selectDiscovered(d)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: 12,
                      borderRadius: 10,
                      border: selected
                        ? "1.5px solid #15803d"
                        : "1px solid rgba(0,0,0,0.12)",
                      background: selected ? "#f0fdf4" : "#fff",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <div>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>
                        {d.label}
                      </p>
                      <p
                        style={{
                          margin: "2px 0 0",
                          fontSize: 11,
                          color: "rgba(0,0,0,0.55)",
                        }}
                      >
                        {d.subtitle}
                      </p>
                    </div>
                    {selected && (
                      <CheckCircle2 size={16} color="#15803d" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Save Form */}
        <form onSubmit={handleAddPrinter} style={{ marginTop: 18 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 14,
            }}
          >
            <label style={labelStyle}>
              PRINTER NAME
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Click a device above or type name"
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              ROLE / ASSIGNMENT
              <select
                value={fn}
                onChange={(e) => setFn(e.target.value as LocalPrinter["function"])}
                style={inputStyle}
              >
                <option value="Counter">Counter (Bills)</option>
                <option value="KOT">KOT (Kitchen Tickets)</option>
                <option value="Kitchen">Kitchen (Fallback)</option>
              </select>
            </label>

            <label style={labelStyle}>
              PAPER WIDTH
              <select
                value={paperWidth}
                onChange={(e) => setPaperWidth(Number(e.target.value) as 58 | 80)}
                style={inputStyle}
              >
                <option value={80}>80mm (42 chars)</option>
                <option value={58}>58mm (32 chars)</option>
              </select>
            </label>
          </div>

          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              onClick={() => setShowManual((v) => !v)}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                fontSize: 12,
                fontWeight: 600,
                textDecoration: "underline",
                color: "rgba(0,0,0,0.65)",
                cursor: "pointer",
              }}
            >
              {showManual
                ? "Hide manual details"
                : "Enter IP / queue manually (advanced)"}
            </button>
          </div>

          {showManual && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: 14,
                marginTop: 12,
              }}
            >
              {connectionType === "wifi" ? (
                <>
                  <label style={labelStyle}>
                    PRINTER IP ADDRESS
                    <input
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="192.168.1.200"
                      style={inputStyle}
                    />
                  </label>
                  <label style={labelStyle}>
                    PORT
                    <input
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      placeholder="9100"
                      style={inputStyle}
                    />
                  </label>
                </>
              ) : (
                <label style={labelStyle}>
                  OS PRINTER / DEVICE NAME
                  <input
                    value={queueName}
                    onChange={(e) => setQueueName(e.target.value)}
                    placeholder="Exact OS printer name"
                    style={inputStyle}
                  />
                </label>
              )}
            </div>
          )}

          <div style={{ marginTop: 16 }}>
            <button
              type="submit"
              className="btn-primary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 18px",
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <Plus size={16} /> Save Printer
            </button>
          </div>
        </form>

        {status && (
          <p
            style={{
              marginTop: 14,
              marginBottom: 0,
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(0,0,0,0.04)",
              fontSize: 12,
              fontWeight: 500,
            }}
          >
            {status}
          </p>
        )}
      </div>

      {/* Configured Printers List */}
      <div className="page-panel">
        <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700 }}>
          Configured Printers ({printers.length})
        </h3>
        {printers.length === 0 ? (
          <p className="muted-note" style={{ margin: 0 }}>
            No printers added yet.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {printers.map((p) => (
              <div
                key={p.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid rgba(0,0,0,0.1)",
                  background: "#fff",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      display: "grid",
                      placeItems: "center",
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      background: "rgba(0,0,0,0.05)",
                    }}
                  >
                    {p.connectionType === "wifi" ? (
                      <Wifi size={16} />
                    ) : p.connectionType === "bluetooth" ? (
                      <Bluetooth size={16} />
                    ) : (
                      <Usb size={16} />
                    )}
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>
                      {p.name}{" "}
                      <span
                        style={{
                          marginLeft: 6,
                          padding: "2px 6px",
                          borderRadius: 4,
                          background: "rgba(0,0,0,0.06)",
                          fontSize: 10,
                          textTransform: "uppercase",
                        }}
                      >
                        {p.function}
                      </span>
                    </p>
                    <p
                      style={{
                        margin: "2px 0 0",
                        fontSize: 12,
                        color: "rgba(0,0,0,0.55)",
                      }}
                    >
                      {p.connectionType === "wifi"
                        ? `${p.host}:${p.port || 9100}`
                        : p.queueName}{" "}
                      · {p.paperWidth}mm
                    </p>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => handleToggle(p)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "6px 10px",
                      borderRadius: 8,
                      border: p.enabled
                        ? "1px solid rgba(21,128,61,0.3)"
                        : "1px solid rgba(0,0,0,0.12)",
                      background: p.enabled ? "#f0fdf4" : "#fff",
                      color: p.enabled ? "#15803d" : "rgba(0,0,0,0.5)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {p.enabled ? (
                      <>
                        <CheckCircle2 size={13} /> Enabled
                      </>
                    ) : (
                      "Disabled"
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={testingId === p.id}
                    onClick={() => handleTestPrint(p)}
                    className="btn-secondary"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "6px 10px",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    <Printer size={13} />
                    {testingId === p.id ? "Sending…" : "Test Print"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id)}
                    aria-label={`Delete ${p.name}`}
                    style={{
                      display: "grid",
                      placeItems: "center",
                      padding: 7,
                      borderRadius: 8,
                      border: "1px solid #fecaca",
                      background: "#fff",
                      color: "#dc2626",
                      cursor: "pointer",
                    }}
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