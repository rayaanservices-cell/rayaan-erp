import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, sparePartsTable, csvImportLogsTable } from "@workspace/db";
import { requireRole } from "../middlewares/auth";

const router: IRouter = Router();
const canWrite = requireRole("admin", "production");
const canRead  = requireRole("admin", "production", "accounts");

// Very small CSV parser (handles quoted fields, trims whitespace)
function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];

  const parseRow = (line: string): string[] => {
    const cols: string[] = [];
    let cur = "";
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
        else { inQuote = !inQuote; }
      } else if (ch === "," && !inQuote) {
        cols.push(cur.trim()); cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const headers = parseRow(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return lines.slice(1).map(line => {
    const vals = parseRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = (vals[i] ?? "").trim(); });
    return row;
  });
}

// Column name aliases → canonical field
const ALIASES: Record<string, string> = {
  partname: "partName", part: "partName", name: "partName",
  quantity: "inStock", qty: "inStock", stock: "inStock", openingstock: "inStock",
  category: "category", cat: "category",
  unit: "unit",
  lowstockalert: "alertAt", alertbelow: "alertAt", alert: "alertAt", lowstock: "alertAt",
  supplier: "supplier",
  rate: "rate", rateperunit: "rate",
  gst: "gstPercent", gstpercent: "gstPercent", gstper: "gstPercent",
  remark: "remarks", remarks: "remarks",
};

function normalise(row: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    const canon = ALIASES[k];
    if (canon) out[canon] = v;
  }
  return out;
}

// POST /spare-parts/import  — accepts raw CSV text body (Content-Type: text/csv or text/plain)
router.post("/spare-parts/import", canWrite, async (req, res): Promise<void> => {
  let raw = "";
  if (typeof req.body === "string") {
    raw = req.body;
  } else if (Buffer.isBuffer(req.body)) {
    raw = req.body.toString("utf8");
  } else {
    res.status(400).json({ error: "Send raw CSV as text body" }); return;
  }

  const rows = parseCsv(raw).map(normalise).filter(r => r.partName);
  if (rows.length === 0) { res.status(400).json({ error: "No valid rows found. Ensure 'Part Name' and 'Quantity' columns exist." }); return; }

  let newCount = 0;
  let updatedCount = 0;

  for (const r of rows) {
    const existing = await db.select().from(sparePartsTable)
      .where(eq(sparePartsTable.partName, r.partName));

    if (existing.length === 0) {
      // New part
      await db.insert(sparePartsTable).values({
        partName: r.partName,
        category: r.category || "Other",
        inStock: String(Number(r.inStock) || 0),
        unit: r.unit || "pcs",
        alertAt: String(Number(r.alertAt) || 5),
        supplier: r.supplier || null,
        rate: String(Number(r.rate) || 0),
        gstPercent: String(Number(r.gstPercent) || 0),
        remarks: r.remarks || null,
      });
      newCount++;
    } else {
      // Update: increase stock, optionally update metadata
      const prev = Number(existing[0].inStock);
      const added = Number(r.inStock) || 0;
      const updates: Record<string, unknown> = { inStock: String(prev + added) };
      if (r.category) updates.category = r.category;
      if (r.unit) updates.unit = r.unit;
      if (r.alertAt) updates.alertAt = String(Number(r.alertAt));
      if (r.supplier) updates.supplier = r.supplier;
      if (r.rate) updates.rate = String(Number(r.rate));
      if (r.gstPercent) updates.gstPercent = String(Number(r.gstPercent));
      if (r.remarks) updates.remarks = r.remarks;
      await db.update(sparePartsTable).set(updates).where(eq(sparePartsTable.id, existing[0].id));
      updatedCount++;
    }
  }

  // Log import
  await db.insert(csvImportLogsTable).values({
    rows: rows.length,
    newCount,
    updatedCount,
    note: `${newCount} new, ${updatedCount} updated`,
  });

  res.json({ rows: rows.length, newCount, updatedCount });
});

// GET /spare-parts/import-history
router.get("/spare-parts/import-history", canRead, async (_req, res): Promise<void> => {
  const logs = await db.select().from(csvImportLogsTable)
    .orderBy(desc(csvImportLogsTable.importedAt))
    .limit(50);
  res.json(logs.map(l => ({
    id: l.id,
    importedAt: l.importedAt.toISOString(),
    rows: l.rows,
    newCount: l.newCount,
    updatedCount: l.updatedCount,
    note: l.note,
  })));
});

export default router;
