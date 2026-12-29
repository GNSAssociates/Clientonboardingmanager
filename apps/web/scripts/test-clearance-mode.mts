/**
 * Who deals with the previous accountant, and drafts reading like the letter
 * they will become.
 *
 *   node_modules/.bin/tsx scripts/test-clearance-mode.mts
 */
import { readClearanceMode as mode, readableMeta as meta } from "../lib/clearance-mode";

let pass = 0;
const failures: string[] = [];
const check = (label: string, actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass++;
  else failures.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

check("nothing recorded: the client is asked", mode(null), "client");
check("we handle it", mode({ includeClearance: false, clearanceMode: "firm" }), "firm");
check("not needed", mode({ includeClearance: false, clearanceMode: "none" }), "none");
check("signing obeys includeClearance, so it wins", mode({ includeClearance: true, clearanceMode: "none" }), "client");
check("older letter, not asked, details held", mode({ includeClearance: false }, true), "firm");
check("older letter, not asked, no details", mode({ includeClearance: false }), "none");
check("switched off but still marked client", mode({ includeClearance: false, clearanceMode: "client" }), "none");

const wizardDraft = { clearanceMode: "firm", includeClearance: true, idDocsMode: "none", businessAddress: "1 High St", utr: null };
check("draft choices are read", mode(meta("draft", { wizardDraft })), "firm");
check("draft address", meta("draft", { wizardDraft }).clientAddress, "1 High St");
check("draft ID choice", meta("draft", { wizardDraft }).idDocsMode, "none");
check("once sent, the old draft is ignored", mode(meta("sent", { includeClearance: true, wizardDraft })), "client");
check("empty draft", mode(meta("draft", null)), "client");

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`${pass} checks passed`);
