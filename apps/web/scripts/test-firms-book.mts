/**
 * Portfolio owner pages: the last VAT quarter, a client's usual month, and links.
 *
 *   npx tsx apps/web/scripts/test-firms-book.mts
 */
import assert from "node:assert/strict";
import * as m from "../app/(staff)/staff/firms/_lib/model.ts";

const real = Date.now;
const on = (iso: string, fn: () => void) => { Date.now = () => new Date(`${iso}T10:00:00`).getTime(); try { fn(); } finally { Date.now = real; } };
const client = (x: Partial<m.Client>) => ({ services: [], volume: [], owner: null, vatMonth: null, crmFee: null, annualFee: null, firm: "gns", ...x }) as unknown as m.Client;
const vol = (month: string, invoices: number, bankLines = 0) => ({ month, files: 1, invoices, bankLines });
let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log("  ok   " + name); };

test("last VAT quarter for each stagger, 23 Dec 2026", () => on("2026-12-23", () => {
  assert.deepEqual(m.lastVat(client({ vatMonth: 3 })), { end: "2026-09-30", due: "2026-11-07" });
  assert.deepEqual(m.lastVat(client({ vatMonth: 12 })), { end: "2026-09-30", due: "2026-11-07" });
  assert.deepEqual(m.lastVat(client({ vatMonth: 1 })), { end: "2026-10-31", due: "2026-12-07" });
  assert.deepEqual(m.lastVat(client({ vatMonth: 11 })), { end: "2026-11-30", due: "2027-01-07" });
}));
test("a quarter ending in December is the last one from 1 January", () => on("2027-01-01", () =>
  assert.deepEqual(m.lastVat(client({ vatMonth: 6 })), { end: "2026-12-31", due: "2027-02-07" })));
test("a 29 February quarter end", () => on("2028-03-05", () =>
  assert.deepEqual(m.lastVat(client({ vatMonth: 2 })), { end: "2028-02-29", due: "2028-04-07" })));
test("no quarter known gives nothing, never a guess", () => assert.equal(m.lastVat(client({})), null));
test("usual month uses finished months only, and the middle one", () => on("2026-12-23", () => {
  assert.equal(m.usualMonth(client({ volume: [vol("2026-12", 900)] })), null);
  assert.equal(m.usualMonth(client({ volume: [vol("2026-10", 10, 20), vol("2026-11", 50), vol("2026-12", 900)] })), 40);
  assert.equal(m.usualMonth(client({ volume: [vol("2026-08", 1000), vol("2026-09", 30), vol("2026-10", 40)] })), 40);
}));
test("recent volume is this month and the two before", () => on("2027-01-10", () =>
  assert.equal(m.recentVolume(client({ volume: [vol("2026-10", 1), vol("2026-11", 2), vol("2026-12", 4), vol("2027-01", 8)] })), 14)));
test("a CRM VAT quarter makes a VAT client", () => { assert.ok(m.has(client({ vatMonth: 3 }), "vat")); assert.ok(!m.has(client({}), "vat")); });
test("an owner's lists keep the owner; other pages drop it", () => {
  const v: m.View = { firm: "all", w: 60, from: [], owner: "Anita Rai" };
  assert.match(m.go("list:acc_win", v, "owner:Anita Rai"), /^\/staff\/firms\/list\/acc_win\?w=60&owner=Anita\+Rai&from=/);
  assert.equal(m.href("/staff/firms", v), "/staff/firms?w=60");
  assert.equal(m.stepPath("owner:Anita Rai"), "/staff/firms/owners/Anita%20Rai");
  assert.ok(m.inView(client({ owner: "Anita Rai" }), v) && !m.inView(client({}), v) && m.inView(client({}), { ...v, owner: m.NO_OWNER }));
});
console.log(`${n} passed`);
