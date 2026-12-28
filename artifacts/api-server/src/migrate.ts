import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

async function migrate() {
  console.log("Running migrations...");

  // Safety: if order_items already has rows, skip destructive column drops only
  const { rows: itemCheck } = await db.execute(sql.raw(`SELECT COUNT(*) as c FROM information_schema.tables WHERE table_name='order_items'`));
  const orderItemsExists = Number((itemCheck[0] as any).c) > 0;
  let skipDestructive = false;
  if (orderItemsExists) {
    const { rows: rowCheck } = await db.execute(sql.raw(`SELECT COUNT(*) as c FROM order_items`));
    skipDestructive = Number((rowCheck[0] as any).c) > 0;
    if (skipDestructive) console.log("  order_items already populated — skipping destructive column drops only.");
  }

  if (!skipDestructive) {
  // Drop old columns from orders table if they exist
  const oldOrderCols = ["product", "qty", "cutting", "fabrication", "painting", "assembly", "delivery"];
  for (const col of oldOrderCols) {
    try {
      await db.execute(sql.raw(`ALTER TABLE orders DROP COLUMN IF EXISTS "${col}"`));
      console.log(`  Dropped orders.${col} (if existed)`);
    } catch (e: any) {
      console.log(`  Skipping orders.${col}: ${e.message}`);
    }
  }

  // Drop old columns from customer_payments if they exist
  const oldPayCols = ["item", "qty", "unit_rate", "price", "gst_rate", "gst_amount", "total", "gst_percent", "amount"];
  for (const col of oldPayCols) {
    try {
      await db.execute(sql.raw(`ALTER TABLE customer_payments DROP COLUMN IF EXISTS "${col}"`));
      console.log(`  Dropped customer_payments.${col} (if existed)`);
    } catch (e: any) {
      console.log(`  Skipping customer_payments.${col}: ${e.message}`);
    }
  }

  } // end !skipDestructive

  // Ensure order_items table exists
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL,
      product TEXT NOT NULL,
      qty NUMERIC(10,2) NOT NULL,
      cutting NUMERIC(10,2),
      fabrication NUMERIC(10,2),
      painting NUMERIC(10,2),
      assembly NUMERIC(10,2),
      delivery NUMERIC(10,2),
      remarks TEXT
    )
  `));
  console.log("  Ensured order_items table");

  // Ensure invoice_items table exists
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL,
      item TEXT NOT NULL,
      qty NUMERIC(10,2) NOT NULL,
      unit_rate NUMERIC(12,2) NOT NULL,
      price NUMERIC(12,2) NOT NULL DEFAULT 0,
      gst_rate NUMERIC(5,2) NOT NULL DEFAULT 18,
      gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      total NUMERIC(12,2) NOT NULL DEFAULT 0
    )
  `));
  console.log("  Ensured invoice_items table");

  // Ensure customer_payments has the new columns
  const newPayCols: Record<string, string> = {
    invoice_date: "TEXT",
    due_date: "TEXT",
    sub_total: "NUMERIC(12,2) NOT NULL DEFAULT 0",
    gst_total: "NUMERIC(12,2) NOT NULL DEFAULT 0",
    total_amount: "NUMERIC(12,2) NOT NULL DEFAULT 0",
    amt_received: "NUMERIC(12,2) NOT NULL DEFAULT 0",
    balance_due: "NUMERIC(12,2) NOT NULL DEFAULT 0",
    payment_status: "TEXT NOT NULL DEFAULT 'Pending'",
  };
  for (const [col, type] of Object.entries(newPayCols)) {
    try {
      await db.execute(sql.raw(`ALTER TABLE customer_payments ADD COLUMN IF NOT EXISTS "${col}" ${type}`));
      console.log(`  Ensured customer_payments.${col}`);
    } catch (e: any) {
      console.log(`  Skipping customer_payments.${col}: ${e.message}`);
    }
  }

  // Ensure spare_parts table exists
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS spare_parts (
      id SERIAL PRIMARY KEY,
      part_name TEXT NOT NULL,
      category TEXT NOT NULL,
      in_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      alert_at NUMERIC(10,2) NOT NULL DEFAULT 5,
      remarks TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    )
  `));
  console.log("  Ensured spare_parts table");
  // Add optional columns if not present
  await db.execute(sql.raw(`ALTER TABLE spare_parts ADD COLUMN IF NOT EXISTS supplier TEXT`));
  await db.execute(sql.raw(`ALTER TABLE spare_parts ADD COLUMN IF NOT EXISTS rate NUMERIC(12,2) NOT NULL DEFAULT 0`));
  await db.execute(sql.raw(`ALTER TABLE spare_parts ADD COLUMN IF NOT EXISTS gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18`));
  console.log("  Ensured spare_parts.supplier / rate / gst_percent");

  // CSV import logs table
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS csv_import_logs (
      id SERIAL PRIMARY KEY,
      imported_at TIMESTAMP DEFAULT NOW() NOT NULL,
      rows INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      note TEXT
    )
  `));
  console.log("  Ensured csv_import_logs table");

  // Ensure machines table exists
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS machines (
      id SERIAL PRIMARY KEY,
      machine_name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    )
  `));
  console.log("  Ensured machines table");
  // Add new machine columns
  await db.execute(sql.raw(`ALTER TABLE machines ADD COLUMN IF NOT EXISTS machine_type TEXT`));
  await db.execute(sql.raw(`ALTER TABLE machines ADD COLUMN IF NOT EXISTS model TEXT`));
  await db.execute(sql.raw(`ALTER TABLE machines ADD COLUMN IF NOT EXISTS created_by TEXT`));
  console.log("  Ensured machines.machine_type / model / created_by");

  // Machine BOM table
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS machine_bom (
      id SERIAL PRIMARY KEY,
      machine_id INTEGER NOT NULL,
      spare_part_id INTEGER NOT NULL,
      qty NUMERIC(10,4) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    )
  `));
  console.log("  Ensured machine_bom table");

  // Machine expenses table
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS machine_expenses (
      id SERIAL PRIMARY KEY,
      machine_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 0
    )
  `));
  console.log("  Ensured machine_expenses table");

  // Ensure stock_activity table exists
  await db.execute(sql.raw(`
    CREATE TABLE IF NOT EXISTS stock_activity (
      id SERIAL PRIMARY KEY,
      action_type TEXT NOT NULL,
      part_id INTEGER,
      part_name TEXT NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 0,
      previous_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
      new_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
      performed_by TEXT,
      remarks TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    )
  `));
  console.log("  Ensured stock_activity table");

  // New columns for orders: stock_deducted flag
  await db.execute(sql.raw(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN NOT NULL DEFAULT false`));
  console.log("  Ensured orders.stock_deducted");

  // New column for order_items: machine_id link
  await db.execute(sql.raw(`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS machine_id INTEGER`));
  console.log("  Ensured order_items.machine_id");

  // New column for dispatch_items: order_id link
  await db.execute(sql.raw(`ALTER TABLE dispatch_items ADD COLUMN IF NOT EXISTS order_id INTEGER`));
  console.log("  Ensured dispatch_items.order_id");

  // New columns for vendor_ledger: GST tracking
  await db.execute(sql.raw(`ALTER TABLE vendor_ledger ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5,2)`));
  await db.execute(sql.raw(`ALTER TABLE vendor_ledger ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(12,2)`));
  await db.execute(sql.raw(`ALTER TABLE vendor_ledger ADD COLUMN IF NOT EXISTS transaction_type TEXT NOT NULL DEFAULT 'Local'`));
  console.log("  Ensured vendor_ledger.gst_rate / gst_amount / transaction_type");

  // GST number columns for customer and vendor
  await db.execute(sql.raw(`ALTER TABLE customer_payments ADD COLUMN IF NOT EXISTS gst_number TEXT`));
  await db.execute(sql.raw(`ALTER TABLE vendor_ledger ADD COLUMN IF NOT EXISTS gst_number TEXT`));
  console.log("  Ensured customer_payments.gst_number / vendor_ledger.gst_number");

  console.log("Migration complete!");
  process.exit(0);
}

migrate().catch(err => { console.error(err); process.exit(1); });
