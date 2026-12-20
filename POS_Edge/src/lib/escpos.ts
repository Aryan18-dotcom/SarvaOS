import type { LocalBranchSettings, LocalOrder } from "./localDb";

export function formatTokenNumber(token: number): string {
  return String(token).padStart(3, "0");
}

function encode(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function line(left: string, right: string, width = 32): string {
  const space = Math.max(1, width - left.length - right.length);
  return `${left}${" ".repeat(space)}${right}\n`;
}

export function buildCounterBillBytes(
  branch: LocalBranchSettings,
  order: LocalOrder,
  width = 32
): number[] {
  const out: number[] = [];
  out.push(0x1b, 0x40); // Init
  out.push(0x1b, 0x61, 0x01); // Center
  out.push(0x1b, 0x45, 0x01); // Bold ON
  out.push(...encode(`${branch.name || "Restaurant"}\n`));
  out.push(0x1b, 0x45, 0x00); // Bold OFF
  if (branch.address) out.push(...encode(`${branch.address}\n`));
  if (branch.gstin) out.push(...encode(`GSTIN: ${branch.gstin}\n`));
  out.push(...encode("-".repeat(width) + "\n"));

  out.push(0x1b, 0x61, 0x00); // Left
  out.push(...encode(line(`TOKEN #${formatTokenNumber(order.tokenNumber)}`, order.paymentMode, width)));
  out.push(...encode(`${new Date(order.createdAt).toLocaleString("en-IN")}\n`));
  if (order.customerName) {
    out.push(...encode(`Cust: ${order.customerName} (${order.customerPhone})\n`));
  }
  out.push(...encode("-".repeat(width) + "\n"));

  for (const item of order.items) {
    out.push(...encode(line(`${item.quantity}x ${item.name}`, item.total.toFixed(2), width)));
    if (item.specialNote) {
      out.push(...encode(`  * ${item.specialNote}\n`));
    }
  }
  out.push(...encode("-".repeat(width) + "\n"));
  out.push(...encode(line("Subtotal", order.subtotal.toFixed(2), width)));
  if (order.discountAmount > 0) {
    out.push(...encode(line(`Discount (${order.discountPercent}%)`, `-${order.discountAmount.toFixed(2)}`, width)));
  }
  out.push(...encode(line("Tax", order.taxAmount.toFixed(2), width)));
  out.push(0x1b, 0x45, 0x01);
  out.push(...encode(line("TOTAL", `Rs ${order.grandTotal.toFixed(2)}`, width)));
  out.push(0x1b, 0x45, 0x00);

  if (order.notes) out.push(...encode(`\nNote: ${order.notes}\n`));
  out.push(0x1b, 0x61, 0x01);
  out.push(...encode("\nThank you!\n\n\n"));
  out.push(0x1d, 0x56, 0x00); // Cut
  return out;
}

export function buildKitchenKotBytes(
  branch: LocalBranchSettings,
  order: LocalOrder,
  width = 32
): number[] {
  const out: number[] = [];
  out.push(0x1b, 0x40);
  out.push(0x1b, 0x61, 0x01);
  out.push(0x1b, 0x45, 0x01);
  out.push(...encode("KITCHEN ORDER TICKET\n"));
  out.push(...encode(`${branch.name || "Kitchen"}\n`));
  out.push(...encode(`TOKEN #${formatTokenNumber(order.tokenNumber)}\n`));
  out.push(0x1b, 0x45, 0x00);
  out.push(...encode(`${new Date(order.createdAt).toLocaleTimeString("en-IN")}\n`));
  out.push(...encode("-".repeat(width) + "\n"));
  out.push(0x1b, 0x61, 0x00);

  for (const item of order.items) {
    out.push(0x1b, 0x45, 0x01);
    out.push(...encode(`${item.quantity} x ${item.name}\n`));
    out.push(0x1b, 0x45, 0x00);
    if (item.specialNote) out.push(...encode(`   Note: ${item.specialNote}\n`));
  }
  if (order.notes) {
    out.push(...encode("-".repeat(width) + "\n"));
    out.push(...encode(`Order note: ${order.notes}\n`));
  }
  out.push(...encode("\n\n\n"));
  out.push(0x1d, 0x56, 0x00);
  return out;
}