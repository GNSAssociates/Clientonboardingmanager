/**
 * The fee shown for an engagement must be the fee in its letter.
 *
 *   npx tsx apps/web/scripts/test-fees.mts
 */
import assert from "node:assert/strict";
import { engagementServices, feeTotals } from "../lib/fees.ts";

const s = (price: number, frequency?: string, oneoff = false) => ({ price, frequency, oneoff });
// Six services at mixed frequencies: once shown as £31,080 a year, really £4,130.
const mixed = feeTotals([s(20, "monthly"), s(20, "monthly"), s(50, "annually"), s(2000, "annually"), s(400, "annually"), s(100, "monthly")]);
assert.equal(mixed.annual, 4130);
assert.equal(Math.round(mixed.monthly * 100) / 100, 344.17);
// No frequency is monthly, as the letter charges it; one-off fees stay out of the yearly figure.
assert.equal(feeTotals([s(525)]).annual, 6300);
assert.equal(feeTotals([s(200, "annually"), s(495, undefined, true)]).annual, 200);
// Extra lines typed into the letter: recurring ones count, one-off ones do not.
const meta = { customFees: [{ description: "Payroll extra", price: 10, frequency: "monthly" }, { description: "Catch-up", price: 1667, frequency: "one-off" }, { description: "No frequency", price: 99 }, { description: "Included", price: 0, frequency: "monthly" }] };
const t = feeTotals(engagementServices([s(1500, "annually"), s(500, "annually")], meta));
assert.equal(t.annual, 2120);
assert.equal(t.oneoff, 1766);
assert.deepEqual(engagementServices(null, null), []);
console.log("fees ok");
