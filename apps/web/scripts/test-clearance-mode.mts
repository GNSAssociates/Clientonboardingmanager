/**
 * Who deals with the previous accountant, and drafts reading like the letter
 * they will become.
 *
 *   node_modules/.bin/tsx scripts/test-clearance-mode.mts
 */
import { authorisedAccountant as who, authorityToShow as show, readClearanceMode as mode, readableMeta as meta } from "../lib/clearance-mode";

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

const firm = { includeClearance: false, clearanceMode: "firm" }, sent = { clearanceSentAt: "x" };
const at = (letterMeta: object, acceptanceData: object, status = "sent") => ({ status, letterMeta, acceptanceData, prevAccountantFirmName: "Old & Co" });
check("shown once we have written to them", show(at(firm, sent)), "Old & Co");
check("not shown before we write", show(at(firm, {})), null);
check("not shown when not needed", show(at({ ...firm, clearanceMode: "none" }, sent)), null);
check("not shown when the client is asked anyway", show(at({}, sent)), null);
check("not shown on a proposal", show(at({ ...firm, sendMode: "proposal_only" }, sent)), null);
check("nobody authorised before signing", who(at({}, { authorityFor: "Old & Co" })), null);
check("the firm they authorised", who(at(firm, { authorityFor: "Old & Co" }, "accepted")), "Old & Co");
check("staff changed the firm after signing", who(at({}, { authorityFor: "Someone Else" }, "accepted")), null);
check("recorded as nobody", who(at({}, { authorityFor: null }, "accepted")), null);
check("paper signature", who(at({}, { signatureMethod: "paper" }, "accepted")), null);
check("signed earlier, was asked", who(at({}, {}, "accepted")), "Old & Co");
check("signed earlier, was not asked", who(at(firm, {}, "accepted")), null);
check("signed earlier, staff changed the firm since", who(at({}, { prevEnteredBy: { by: "P" } }, "accepted")), null);

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`${pass} checks passed`);
