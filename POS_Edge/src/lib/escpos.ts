import type { LocalBranchSettings, LocalOrder } from "./localDb";

const BLOCK_SIZE = 99999;

function indexToAlphaPrefix(blockIndex: number): string {
  // 0 -> "", 1 -> "A", 2 -> "B", ..., 26 -> "Z", 27 -> "AA"
  if (blockIndex <= 0) return "";
  let n = blockIndex;
  let prefix = "";
  while (n > 0) {
    n -= 1;
    prefix = String.fromCharCode(65 + (n % 26)) + prefix;
    n = Math.floor(n / 26);
  }
  return prefix;
}

export function formatTokenNumber(token: number): string {
  const safe = Math.max(0, Math.floor(Number(token) || 0));
  if (safe === 0) return "000";

  const blockIndex = Math.floor((safe - 1) / BLOCK_SIZE);
  const seqInBlock = ((safe - 1) % BLOCK_SIZE) + 1;
  const prefix = indexToAlphaPrefix(blockIndex);

  return prefix
    ? `${prefix}${String(seqInBlock).padStart(5, "0")}`
    : String(seqInBlock).padStart(3, "0");
}

function encode(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function line(left: string, right: string, width = 32): string {
  const space = Math.max(1, width - left.length - right.length);
  return `${left}${" ".repeat(space)}${right}\n`;
}

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Strips raw ESC/POS binary control sequences if a caller only has a byte array
 * and needs plain text for an OS / HTML printer.
 */
export function escPosToPlainText(bytes: number[] | Uint8Array): string {
  const raw = new TextDecoder().decode(
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  );
  return raw
    .replace(/\x1b[aE!\-\x4d]./g, "")
    .replace(/\x1d[!BV]./g, "")
    .replace(/\x1b[@-Z\\-_]/g, "")
    .replace(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .trim();
}

// ============================================================
// 1. RAW ESC/POS BYTES (for Wi-Fi TCP 9100 Thermal Printers)
// ============================================================

export function buildCounterBillBytes(
  branch: LocalBranchSettings,
  order: LocalOrder,
  width = 32
): number[] {
  const out: number[] = [];
  out.push(0x1b, 0x40); // Init

  // Header (Centered, Bold + Double Height/Width)
  out.push(0x1b, 0x61, 0x01); // Center
  out.push(0x1b, 0x45, 0x01); // Bold ON
  out.push(0x1d, 0x21, 0x11); // Double width & height
  out.push(...encode(`${branch.name || "Restaurant"}\n`));
  out.push(0x1d, 0x21, 0x00); // Normal size
  out.push(0x1b, 0x45, 0x00); // Bold OFF
  if (branch.address) out.push(...encode(`${branch.address}\n`));
  if (branch.gstin) out.push(...encode(`GSTIN: ${branch.gstin}\n`));
  out.push(...encode("=".repeat(width) + "\n"));

  // Token & Metadata
  out.push(0x1b, 0x61, 0x00); // Left
  out.push(0x1b, 0x45, 0x01);
  out.push(
    ...encode(
      line(
        `TOKEN #${formatTokenNumber(order.tokenNumber)}`,
        order.paymentMode,
        width
      )
    )
  );
  out.push(0x1b, 0x45, 0x00);
  out.push(...encode(`${new Date(order.createdAt).toLocaleString("en-IN")}\n`));
  if (order.customerName || order.customerPhone) {
    out.push(
      ...encode(
        `Cust: ${order.customerName || "Walk-in"}${
          order.customerPhone ? ` (${order.customerPhone})` : ""
        }\n`
      )
    );
  }
  out.push(...encode("-".repeat(width) + "\n"));

  // Items (only item-level specialNote is shown; order.notes is hidden from customer)
  for (const item of order.items) {
    out.push(0x1b, 0x45, 0x01);
    out.push(
      ...encode(
        line(`${item.quantity}x ${item.name}`, item.total.toFixed(2), width)
      )
    );
    out.push(0x1b, 0x45, 0x00);
    if (item.specialNote) {
      out.push(...encode(`  * ${item.specialNote}\n`));
    }
  }

  out.push(...encode("-".repeat(width) + "\n"));
  out.push(...encode(line("Subtotal", order.subtotal.toFixed(2), width)));
  if (order.discountAmount > 0) {
    out.push(
      ...encode(
        line(
          `Discount (${order.discountPercent}%)`,
          `-${order.discountAmount.toFixed(2)}`,
          width
        )
      )
    );
  }
  out.push(...encode(line("Tax", order.taxAmount.toFixed(2), width)));
  out.push(...encode("=".repeat(width) + "\n"));

  out.push(0x1b, 0x45, 0x01);
  out.push(0x1d, 0x21, 0x01); // Double height
  out.push(
    ...encode(line("TOTAL", `Rs ${order.grandTotal.toFixed(2)}`, width))
  );
  out.push(0x1d, 0x21, 0x00);
  out.push(0x1b, 0x45, 0x00);

  if (order.paymentMode === "UPI" && branch.upiId) {
    out.push(...encode("-".repeat(width) + "\n"));
    out.push(0x1b, 0x61, 0x01);
    out.push(...encode(`Pay via UPI: ${branch.upiId}\n`));
    out.push(...encode(`Amount: Rs ${order.grandTotal.toFixed(2)}\n`));
  }

  out.push(0x1b, 0x61, 0x01);
  out.push(...encode("\nThank you! Visit Again.\n\n\n"));
  out.push(0x1d, 0x56, 0x00); // Cut
  return out;
}

export function buildKitchenKotBytes(
  branch: LocalBranchSettings,
  order: LocalOrder,
  width = 32
): number[] {
  const out: number[] = [];
  out.push(0x1b, 0x40); // Init
  out.push(0x1b, 0x61, 0x01); // Center
  out.push(0x1b, 0x45, 0x01); // Bold ON
  out.push(...encode("KITCHEN ORDER TICKET\n"));
  out.push(...encode(`${branch.name || "Kitchen"}\n`));
  out.push(0x1d, 0x21, 0x11); // Double width & height for Token #
  out.push(...encode(`TOKEN #${formatTokenNumber(order.tokenNumber)}\n`));
  out.push(0x1d, 0x21, 0x00);
  out.push(0x1b, 0x45, 0x00);
  out.push(...encode(`${new Date(order.createdAt).toLocaleTimeString("en-IN")}\n`));
  out.push(...encode("=".repeat(width) + "\n"));
  out.push(0x1b, 0x61, 0x00);

  for (const item of order.items) {
    out.push(0x1b, 0x45, 0x01);
    out.push(0x1d, 0x21, 0x01); // Double height item line
    out.push(...encode(`${item.quantity} x ${item.name}\n`));
    out.push(0x1d, 0x21, 0x00);
    out.push(0x1b, 0x45, 0x00);
    if (item.specialNote) {
      out.push(0x1b, 0x45, 0x01);
      out.push(...encode(`   * NOTE: ${item.specialNote}\n`));
      out.push(0x1b, 0x45, 0x00);
    }
  }

  if (order.notes) {
    out.push(...encode("-".repeat(width) + "\n"));
    out.push(0x1b, 0x45, 0x01);
    out.push(...encode(`ORDER NOTE: ${order.notes}\n`));
    out.push(0x1b, 0x45, 0x00);
  }

  out.push(...encode("\n\n\n"));
  out.push(0x1d, 0x56, 0x00); // Cut
  return out;
}

// ============================================================
// 2. RICH HTML RECEIPTS (for OS / HP Smart Tank / Inkjet Print)
// ============================================================

export function buildCounterBillHtml(
  branch: LocalBranchSettings,
  order: LocalOrder,
  paperWidth: 58 | 80 = 80,
  qrDataUrl?: string
): string {
  const maxWidth = paperWidth === 58 ? "220px" : "300px";
  const rows = order.items
    .map(
      (item) => `
      <tr>
        <td style="padding:5px 0;vertical-align:top;">
          <div style="font-weight:700;font-size:13px;color:#000;">
            ${escapeHtml(String(item.quantity))}x ${escapeHtml(item.name)}
          </div>
          ${
            item.specialNote
              ? `<div style="margin-top:3px;padding:2px 6px;border-left:2px solid #000;font-size:11px;font-weight:600;color:#111;">
                  Note: ${escapeHtml(item.specialNote)}
                </div>`
              : ""
          }
        </td>
        <td style="padding:5px 0;text-align:right;vertical-align:top;font-weight:700;font-size:13px;white-space:nowrap;">
          ${item.total.toFixed(2)}
        </td>
      </tr>`
    )
    .join("");

  const showQr = Boolean(
    qrDataUrl && order.paymentMode === "UPI" && order.grandTotal > 0
  );

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { margin: 8mm; }
    body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: #000; }
    .receipt { width: ${maxWidth}; max-width: 100%; margin: 0; }
  </style>
</head>
<body>
  <div class="receipt">
    <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
      <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:0.3px;">
        ${escapeHtml(branch.name || "Restaurant")}
      </h1>
      ${
        branch.address
          ? `<div style="font-size:11px;margin-top:2px;">${escapeHtml(branch.address)}</div>`
          : ""
      }
      ${
        branch.gstin
          ? `<div style="font-size:11px;font-weight:600;margin-top:2px;">GSTIN: ${escapeHtml(branch.gstin)}</div>`
          : ""
      }
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
      <span style="font-size:16px;font-weight:800;">TOKEN #${escapeHtml(formatTokenNumber(order.tokenNumber))}</span>
      <span style="font-size:12px;font-weight:700;border:1px solid #000;padding:1px 6px;border-radius:4px;">
        ${escapeHtml(order.paymentMode)}
      </span>
    </div>
    <div style="font-size:11px;color:#222;">${escapeHtml(new Date(order.createdAt).toLocaleString("en-IN"))}</div>
    ${
      order.customerName || order.customerPhone
        ? `<div style="font-size:12px;font-weight:600;margin-top:2px;">
            Cust: ${escapeHtml(order.customerName || "Walk-in")}${
              order.customerPhone ? ` (${escapeHtml(order.customerPhone)})` : ""
            }
          </div>`
        : ""
    }

    <table style="width:100%;border-collapse:collapse;border-top:1px dashed #000;border-bottom:1px dashed #000;margin:8px 0;">
      <tbody>${rows}</tbody>
    </table>

    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <tr>
        <td style="padding:2px 0;">Subtotal</td>
        <td style="padding:2px 0;text-align:right;font-weight:600;">${order.subtotal.toFixed(2)}</td>
      </tr>
      ${
        order.discountAmount > 0
          ? `<tr>
              <td style="padding:2px 0;">Discount (${order.discountPercent}%)</td>
              <td style="padding:2px 0;text-align:right;font-weight:600;">-${order.discountAmount.toFixed(2)}</td>
            </tr>`
          : ""
      }
      <tr>
        <td style="padding:2px 0;">Tax</td>
        <td style="padding:2px 0;text-align:right;font-weight:600;">${order.taxAmount.toFixed(2)}</td>
      </tr>
    </table>

    <div style="display:flex;justify-content:space-between;align-items:center;border-top:2px solid #000;border-bottom:2px solid #000;padding:6px 0;margin-top:6px;">
      <span style="font-size:17px;font-weight:900;">TOTAL</span>
      <span style="font-size:19px;font-weight:900;">Rs ${order.grandTotal.toFixed(2)}</span>
    </div>

    ${
      showQr
        ? `<div style="text-align:center;margin-top:12px;padding:10px 8px;border:1px dashed #000;border-radius:6px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.5px;margin-bottom:6px;">
              SCAN TO PAY VIA UPI
            </div>
            <img src="${qrDataUrl}" alt="UPI QR" style="width:140px;height:140px;display:block;margin:0 auto;" />
            <div style="font-size:13px;font-weight:800;margin-top:6px;">
              Rs ${order.grandTotal.toFixed(2)}
            </div>
            ${
              branch.upiId
                ? `<div style="font-size:10px;color:#333;margin-top:2px;">${escapeHtml(branch.upiId)}</div>`
                : ""
            }
          </div>`
        : ""
    }

    <div style="text-align:center;font-size:12px;font-weight:600;margin-top:12px;">
      Thank you! Visit Again.
    </div>
  </div>
</body>
</html>`;
}

export function buildKitchenKotHtml(
  branch: LocalBranchSettings,
  order: LocalOrder,
  paperWidth: 58 | 80 = 80
): string {
  const maxWidth = paperWidth === 58 ? "220px" : "300px";
  const rows = order.items
    .map(
      (item) => `
      <div style="padding:7px 0;border-bottom:1px dashed #000;">
        <div style="font-size:15px;font-weight:700;color:#000;">
          ${escapeHtml(String(item.quantity))} &times; ${escapeHtml(item.name)}
        </div>
        ${
          item.specialNote
            ? `<div style="margin-top:4px;padding:4px 8px;border:1.5px solid #000;background:#fff;font-size:12px;font-weight:700;">
                NOTE: ${escapeHtml(item.specialNote)}
              </div>`
            : ""
        }
      </div>`
    )
    .join("");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { margin: 8mm; }
    body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: #000; }
    .kot { width: ${maxWidth}; max-width: 100%; margin: 0; }
  </style>
</head>
<body>
  <div class="kot">
    <div style="text-align:center;border-bottom:1.5px solid #000;padding-bottom:8px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:1px;">KITCHEN ORDER TICKET</div>
      <div style="font-size:12px;font-weight:500;margin-top:2px;">${escapeHtml(branch.name || "Kitchen")}</div>
      <h1 style="margin:6px 0 2px;font-size:26px;font-weight:800;">
        TOKEN #${escapeHtml(formatTokenNumber(order.tokenNumber))}
      </h1>
      <div style="font-size:12px;font-weight:600;">${escapeHtml(new Date(order.createdAt).toLocaleTimeString("en-IN"))}</div>
    </div>

    <div style="margin-top:6px;">${rows}</div>

    ${
      order.notes
        ? `<div style="margin-top:10px;padding:6px 8px;border:1.5px solid #000;background:#fff;color:#000;font-size:13px;font-weight:700;">
            ORDER NOTE: ${escapeHtml(order.notes)}
          </div>`
        : ""
    }
  </div>
</body>
</html>`;
}