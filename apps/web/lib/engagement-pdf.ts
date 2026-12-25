/**
 * Engagement letter → PDF, built with pdf-lib.
 *
 * Modelled directly on clearance-pdf.ts (page geometry, wrap()/sanitize()/
 * embedDataUri()/hexToRgb() helpers, the repeating letterhead header and
 * practice-details footer, the badge row, and the partner signature block).
 * pdf-lib is used because it is the only PDF engine that loads on the cPanel /
 * Passenger host — @react-pdf/renderer (lib/letter-pdf.tsx) does not.
 *
 * Content is sourced from the existing HTML letter engine so the legal text
 * stays byte-for-byte identical to what clients already see and sign:
 *   - lib/letter-html.ts        — LetterData, fee maths, scope rows, the
 *                                  intro/closing override text, and the
 *                                  hardcoded body clauses (copied verbatim
 *                                  below, since they live inline in the HTML
 *                                  template rather than in a reusable export).
 *   - lib/terms-of-business.ts  — buildTermsOfBusinessHtml / buildPrivacyNoticeHtml
 *   - lib/service-schedules.ts  — buildSchedulesHtml (per-service schedules)
 * Those HTML-returning functions are called as-is and their output is run
 * through htmlToBlocks() (a tiny tag-stripping parser) rather than
 * re-typed — this guarantees the wording matches the HTML letter exactly.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { FirmConfig } from "./firms";
import { DANCING_SCRIPT_DATA_URI } from "./font-cursive";
import { adviceFeeLines, adviceTotal, adviceTitle, adviceIntroHtml, advicePaymentText, adviceBasisHtml, adviceScheduleHtml, adviceAcceptanceText } from "./letter-advice";
import {
  nonCompanyDutiesHtml,
  CLIENT_TYPE_TERMS,
  scopeRowsForServices,
  type LetterData,
  type LetterService,
  type CustomFee,
  type AuditData,
} from "./letter-html";
import { renderVars, templateDef } from "./email-templates-lib";
import { whoDoesTheWork, howWeLookAfterYourData, gdprName, hasAllSchedules, identityChecks, isMinimum, rightToCancel, type Clause } from "./letter-clauses";
import { buildSchedulesHtml } from "./service-schedules";
import { buildTermsOfBusinessHtml, buildPrivacyNoticeHtml } from "./terms-of-business";
import { GNS_LOGO_DATA_URI, GNS_SIGNATURE_DATA_URI } from "./brand-assets";
import { SG_SIGNATURE_DATA_URI } from "./sg-signature";
import { MG_SIGNATURE_DATA_URI } from "./mg-signature";
import { ACCA_LOGO_DATA_URI } from "./acca-logo";
import { ICAEW_LOGO_DATA_URI } from "./icaew-logo";
import { CIOT_LOGO_DATA_URI } from "./ciot-logo";
import { fmtGBP as gbp } from "./format";
/* Types and labels only — the renderer itself is imported lazily at the point
   of use, so an engagement without a 64-8 never loads the form template. */
import { FORM_648_TAX_LABELS, type Form648Taxes } from "./form-648-shared";

const PARTNER_SIGNATURES: Record<string, string> = {
  "Lekh Nath Ghimire": GNS_SIGNATURE_DATA_URI,
  "Subash Ghimire": SG_SIGNATURE_DATA_URI,
  "Mahesh Giri": MG_SIGNATURE_DATA_URI,
};

const PARTNER_DESIGNATIONS: Record<string, string> = {
  "Lekh Nath Ghimire": "ACCA, MBA, ICAEW (ACA), CIOT",
  "Subash Ghimire": "ACCA, MBA",
  "Mahesh Giri": "ACCA, MA",
};

const BODY_BADGES: Record<string, string> = {
  ACCA: ACCA_LOGO_DATA_URI,
  ICAEW: ICAEW_LOGO_DATA_URI,
  CIOT: CIOT_LOGO_DATA_URI,
};

// ── Page geometry (A4, in points) — same as clearance-pdf.ts ─────────────────
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 52;
// Right margin trimmed to 40% of the left (was symmetric at 52pt) — the wide
// right edge read as lopsided against the left-aligned body text. Everything
// drawn at `x: MARGIN_X, width: CONTENT_W` follows automatically; only the
// handful of right-anchored elements reference MARGIN_RIGHT directly.
const MARGIN_RIGHT = 21;
const CONTENT_W = PAGE_W - MARGIN_X - MARGIN_RIGHT;

const LOGO_TOP = PAGE_H - 28;
const LOGO_H = 32;
const TAGLINE_Y = PAGE_H - 44;
const REGLINE_Y = PAGE_H - 57;
const HEADER_RULE_Y = PAGE_H - 70;
const BODY_TOP = PAGE_H - 96;

const FOOTER_RULE_Y = 70;
const BADGE_H = 14;
const FOOTER_TEXT_Y = 39;
const BODY_BOTTOM = FOOTER_RULE_Y + 16;

// Clean plain-white page background on every page (client feedback: professional,
// not mixed). Single named const so it's easy to change to a uniform tint later.
const CREAM_BG = rgb(1, 1, 1);

const BODY_SIZE = 11;

/** The faces a letter can be set in. */
export type LetterFont = "times" | "helvetica" | "bookman";

export const LETTER_FONT_LABELS: Record<LetterFont, string> = {
  times: "Times New Roman",
  helvetica: "Helvetica (sans serif)",
  bookman: "Bookman Old Style",
};

/**
 * Bookman, if a licensed font file has been provided.
 *
 * Bookman Old Style is not one of the fourteen faces built into every PDF
 * reader, so unlike Times it has to be embedded — which means shipping the
 * font file, which means having the right to. Drop a TTF at
 * `apps/web/lib/fonts/bookman.ttf` (regular, and optionally -bold / -italic
 * beside it) and it is used; with no file the letter is set in Times and says
 * nothing, because a contract quietly rendering in an unexpected face is worse
 * than one rendering in the default.
 */
async function embedBookman(pdf: PDFDocument): Promise<
  { regular: PDFFont; bold: PDFFont; italic: PDFFont } | null
> {
  try {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "apps", "web", "lib", "fonts");
    const read = async (name: string) => {
      try { return await readFile(join(dir, name)); } catch { return null; }
    };
    const regularBytes = await read("bookman.ttf");
    if (!regularBytes) return null;
    const regular = await pdf.embedFont(regularBytes, { subset: true });
    const boldBytes = await read("bookman-bold.ttf");
    const italicBytes = await read("bookman-italic.ttf");
    return {
      regular,
      bold: boldBytes ? await pdf.embedFont(boldBytes, { subset: true }) : regular,
      italic: italicBytes ? await pdf.embedFont(italicBytes, { subset: true }) : regular,
    };
  } catch (e) {
    console.warn("Bookman could not be embedded; the letter falls back to Times.", e);
    return null;
  }
}
const LINE = 14.5;
const SMALL_LINE = 12.5;
const GREY = rgb(0.42, 0.45, 0.5);
const INK = rgb(0.11, 0.13, 0.17);
const HEADING = rgb(0.13, 0.18, 0.32); // deep navy ink for titles/headings
const HAIRLINE = rgb(0.8, 0.78, 0.72);
const TABLE_HEAD_BG = rgb(0.1, 0.12, 0.16);
const TABLE_ALT_BG = rgb(0.94, 0.91, 0.85);
const TABLE_TOTAL_BG = rgb(0.9, 0.87, 0.79);

/** Standard fonts use WinAnsi: map typographic characters and drop anything else. */
function sanitize(text: string): string {
  return String(text ?? "")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

async function embedDataUri(pdf: PDFDocument, dataUri: string): Promise<PDFImage | null> {
  const m = /^data:image\/(png|jpe?g);base64,([\s\S]+)$/i.exec(dataUri ?? "");
  if (!m) return null;
  try {
    const bytes = Buffer.from(m[2]!, "base64");
    return m[1]!.toLowerCase() === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null; // never let a bad asset block the letter
  }
}

/** Greedy word wrap to a pixel width. */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitize(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      let chunk = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      line = chunk;
    } else line = word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

// ── Minimal HTML → block parser ───────────────────────────────────────────────
// The terms-of-business / privacy-notice / service-schedule content is only
// ever emitted as h1/h2/h3/p/li tags (plus inline <strong>/<em> which we flatten
// to plain text for pdf-lib). This keeps the wording byte-identical to the HTML
// letter without re-typing thousands of words of legal copy.
type Block = { type: "h1" | "h2" | "h3" | "p" | "li"; text: string };

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, "’")
    .replace(/&lsquo;/g, "‘");
}

function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const re = /<(h1|h2|h3|p|li)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const type = m[1]!.toLowerCase() as Block["type"];
    const inner = decodeEntities(m[2]!.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (inner) blocks.push({ type, text: inner });
  }
  return blocks;
}

export interface EngagementPdfInput extends LetterData {
  /** When rendering the SIGNED copy: the client's signatory + timestamp for a
   *  signed-confirmation stamp under the signature block. */
  signedName?: string;
  /** PNG data URL when the client DREW their signature or uploaded an image of
   *  one. Drawn above the rule in place of the script-font name; the typed
   *  legal name still prints beneath it, because that is what the audit trail
   *  and Companies House record carry. */
  signedImage?: string | null;
  signedAt?: string;
  signedIp?: string;
  /** Full e-signature audit trail. When present, an Adobe Sign-style
   *  "Certificate of Completion" page is appended (agreement history, signature
   *  details, document fingerprint, legal basis). */
  audit?: AuditData | null;
  /** Which face the letter is set in.
   *
   *  "times" is the default: a contract reads as a contract in a serif, and
   *  Times is one of the fourteen faces every PDF reader has built in, so the
   *  letter looks the same on the client's screen as on ours without carrying
   *  a font file around inside every document.
   *
   *  "bookman" needs a licensed font file embedded (see BOOKMAN_FONT below);
   *  until one is present it falls back to Times rather than silently
   *  rendering in something else. */
  letterFont?: LetterFont;
  /** Staff preview of how the contract will look once signed, rendered before
   *  any client has signed it. Stamps every page as a specimen: it carries a
   *  signature the client has not actually given, so it must never be capable
   *  of being mistaken for — or passed off as — an executed contract. */
  specimen?: boolean;
  /** The client signed a printed copy by hand; staff recorded it here.
   *
   *  Changes what the signature block SAYS, on purpose. No handwriting is drawn
   *  and no "electronically executed" stamp is printed, because neither is true
   *  — the signature exists on paper, not in this system. It states that fact
   *  and who recorded it, so the file shows what actually happened and the
   *  wet-signed original remains the executed document. */
  signedOnPaper?: { recordedBy: string; recordedAt: string } | null;
  /** Draw empty ruled lines for a hand signature on the UNSIGNED copy.
   *
   *  For the download that gets printed and posted. Without it the printed
   *  contract has the firm's signature and nowhere at all for the client to
   *  sign. Ignored once there is a signature, and never applied to the
   *  on-screen letter, so the electronic signing flow is untouched. */
  paperSignatureBlock?: boolean;
  /** HMRC form 64-8 to append, with the taxes it authorises. Null = none.
   *
   *  Resolve this with resolve648() rather than reading letterMeta directly, so
   *  a signed contract keeps the authorisation the client actually signed. */
  form648?: { taxes: Form648Taxes } | null;
}

export async function buildEngagementPdf(input: EngagementPdfInput): Promise<Buffer> {
  const d = input;
  const f: FirmConfig = d.firm;
  const partner = d.partnerName?.trim() || f.partnerName;
  const regBody = d.regBody || f.regBody;
  const isManual = d.paymentMethod === "manual";
  const advice = d.adviceMode === true; // one-off advice letter (lib/letter-advice.ts)
  const showAnnexA = d.includeAnnexA !== false && !advice;
  const isCompanyClient = (d.clientType ?? "limited") === "limited" || (d.clientType ?? "limited") === "llp";
  const adviceLines = advice ? adviceFeeLines(d.services, d.customFees ?? []) : [];
  const adviceFee = adviceTotal(adviceLines);
  const terms = CLIENT_TYPE_TERMS[d.clientType ?? "limited"] ?? CLIENT_TYPE_TERMS.limited!;
  // Unified professional navy for every entity's letter accents (rules, labels,
  // subtitle). The bright brand red/purple read as less formal on a legal
  // engagement letter; the brand identity stays in the letterhead logo.
  const accent = rgb(0.13, 0.20, 0.40);

  const docVars = { actFor: terms.actFor, companyName: d.companyName, firmName: f.name };
  const introText = renderVars(d.introOverrideHtml || templateDef("doc_engagement_intro")!.defaultBody, docVars);
  const closingText = renderVars(d.closingOverrideHtml || templateDef("doc_engagement_closing")!.defaultBody, docVars);

  // ── Fee maths — identical to buildLetterHtml() in letter-html.ts ───────────
  const monthly = d.services.filter((s) => !s.oneoff);
  const oneoff = d.services.filter((s) => s.oneoff);
  const customFees = (d.customFees ?? []).filter((c) => c.description.trim());
  const svcToMonthly = (s: LetterService) => {
    if (s.frequency === "annually") return s.price / 12;
    if (s.frequency === "quarterly") return s.price / 3;
    return s.price;
  };
  const svcToAnnual = (s: LetterService) => {
    if (s.frequency === "annually") return s.price;
    if (s.frequency === "quarterly") return s.price * 4;
    return s.price * 12;
  };
  /* AN ADDITIONAL FEE AGREED MONTHLY IS A MONTHLY FEE.
     This counted every custom fee as one-off, whatever frequency it was agreed
     at, while the HTML letter split them properly. A £30/month additional
     payroll run therefore appeared on the signed screen as £360 a year and in
     the emailed PDF as £30 charged once — two versions of the same executed
     contract, £330 a year apart. Same split as letter-html.ts, so they agree. */
  const customRecurring = customFees.filter((c) => c.frequency && c.frequency !== "one-off");
  const customOneoff = customFees.filter((c) => !c.frequency || c.frequency === "one-off");
  const cfToMonthly = (c: CustomFee) =>
    c.frequency === "annually" ? c.price / 12 : c.frequency === "quarterly" ? c.price / 3 : c.price;
  const cfToAnnual = (c: CustomFee) =>
    c.frequency === "annually" ? c.price : c.frequency === "quarterly" ? c.price * 4 : c.price * 12;

  const totalMonthly = monthly.reduce((s, x) => s + svcToMonthly(x), 0)
    + customRecurring.reduce((s, c) => s + cfToMonthly(c), 0);
  const totalAnnual = monthly.reduce((s, x) => s + svcToAnnual(x), 0)
    + customRecurring.reduce((s, c) => s + cfToAnnual(c), 0);
  const totalOneoff = oneoff.reduce((s, x) => s + x.price, 0)
    + customOneoff.reduce((s, c) => s + c.price, 0);

  const monthlyIds = monthly.map((s) => s.id ?? "");
  // Coverage/threshold text only — NEVER a chargeable fee, never in the totals above.
  const scopeRows = scopeRowsForServices(monthlyIds, d.scopeRows, d.dataTerms);

  const minimum = isMinimum(d.dataTerms);
  const gdpr = gdprName(d.dataTerms);
  const cancel = rightToCancel(f, d.clientType, d.dataTerms);
  const schedulesHtml = buildSchedulesHtml({
    minimum,
    allSchedules: hasAllSchedules(d.dataTerms),
    clientType: d.clientType,
    serviceIds: monthlyIds,
    hasOneoff: oneoff.length > 0 || customFees.length > 0,
    firmName: f.name,
    regBody: f.regBody,
  });
  const tobOpts = { firmName: f.name, firmLegalName: f.legalName, firmAddress: `${f.address}, ${f.city} ${f.postcode}`, regBody, firmEmail: f.email };
  const termsHtml = buildTermsOfBusinessHtml({ ...tobOpts, dataTerms: d.dataTerms });
  const privacyHtml = buildPrivacyNoticeHtml({ ...tobOpts, companyNumber: f.companyNumber, icoNumber: f.icoNumber || d.dataTerms?.icoNumber, dataTerms: d.dataTerms });

  // ── Document setup ──────────────────────────────────────────────────────────
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Engagement Letter - ${sanitize(d.companyName)}`);
  pdf.setAuthor(f.legalName);
  pdf.setSubject("Letter of Engagement — Contract for Services");
  pdf.setProducer(f.legalName);
  pdf.setCreationDate(new Date());

  /* THE BODY FACE IS A CHOICE.
   *
   * Headings were always serif while the body stayed Helvetica. That reads as
   * a web page rather than a contract, so the body now follows the same choice
   * and Times is the default. Helvetica remains available for anyone who
   * prefers it; Bookman needs a licensed file (see BOOKMAN_FONT). */
  /* The per-letter choice wins; otherwise the practice's default, which is
     LETTER_FONT in the environment so it can be changed without a release.
     Read here rather than at each of the six call sites: a draft and its
     signed copy rendering in different faces, because one caller was missed,
     is the kind of difference a client notices and nobody can explain. */
  const envDefault = (process.env.LETTER_FONT ?? "").trim().toLowerCase();
  const chosen: LetterFont =
    d.letterFont
    ?? (envDefault === "helvetica" || envDefault === "bookman" || envDefault === "times"
          ? (envDefault as LetterFont)
          : "times");
  const bookman = chosen === "bookman" ? await embedBookman(pdf) : null;

  const font = bookman?.regular ?? await pdf.embedFont(
    chosen === "helvetica" ? StandardFonts.Helvetica : StandardFonts.TimesRoman);
  const bold = bookman?.bold ?? await pdf.embedFont(
    chosen === "helvetica" ? StandardFonts.HelveticaBold : StandardFonts.TimesRomanBold);
  const italic = bookman?.italic ?? await pdf.embedFont(
    chosen === "helvetica" ? StandardFonts.HelveticaOblique : StandardFonts.TimesRomanItalic);

  // Titles and headings. Kept as their own variables because a few places want
  // a serif heading even when the body is set in Helvetica.
  const serif = bookman?.regular ?? await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = bookman?.bold ?? await pdf.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = bookman?.italic ?? await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const script = await pdf.embedFont(Buffer.from(DANCING_SCRIPT_DATA_URI.split(",")[1]!, "base64"));
  const logo = await embedDataUri(pdf, GNS_LOGO_DATA_URI);
  const signature = await embedDataUri(pdf, PARTNER_SIGNATURES[partner] ?? GNS_SIGNATURE_DATA_URI);

  const badgeByBody = new Map<string, PDFImage>();
  for (const body of f.regBodies ?? []) {
    const uri = BODY_BADGES[body.toUpperCase()];
    if (!uri) continue;
    const img = await embedDataUri(pdf, uri);
    if (img) badgeByBody.set(body.toUpperCase(), img);
  }

  let page!: PDFPage;
  let y = 0;

  const drawFurniture = (p: PDFPage) => {
    // Client requirement 1: cream background, drawn first, behind everything.
    p.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: CREAM_BG });

    /* Specimen stamp, on EVERY page and impossible to miss. This copy shows a
       signature the client has not given, so it exists only to show staff what
       the executed contract will look like. Marking just the first page would
       leave every other page indistinguishable from a real signed contract the
       moment someone prints or forwards it. */
    if (d.specimen) {
      const band = 18;
      p.drawRectangle({ x: 0, y: PAGE_H - band, width: PAGE_W, height: band, color: rgb(0.72, 0.11, 0.11) });
      const label = sanitize("SPECIMEN - PREVIEW ONLY - NOT A SIGNED CONTRACT");
      p.drawText(label, {
        x: (PAGE_W - bold.widthOfTextAtSize(label, 8.5)) / 2,
        y: PAGE_H - band + 5.5,
        size: 8.5, font: bold, color: rgb(1, 1, 1),
      });
    }

    // ── Header ──────────────────────────────────────────────────────────────
    if (logo) {
      const w = (logo.width / logo.height) * LOGO_H;
      p.drawImage(logo, { x: MARGIN_X, y: LOGO_TOP - LOGO_H, width: w, height: LOGO_H });
    }
    const tagline = sanitize(f.tagline ?? "Truly Professional");
    p.drawText(tagline, {
      x: PAGE_W - MARGIN_RIGHT - serifItalic.widthOfTextAtSize(tagline, 12),
      y: TAGLINE_Y,
      size: 12,
      font: serifItalic,
      color: accent,
    });
    const reg = f.regNumber ? `${f.regNumberLabel ?? f.regBody} Registration No. ${f.regNumber}` : `Registered in England and Wales No. ${f.companyNumber}`;
    p.drawText(sanitize(reg), {
      x: PAGE_W - MARGIN_RIGHT - font.widthOfTextAtSize(sanitize(reg), 7.5),
      y: REGLINE_Y,
      size: 7.5,
      font,
      color: GREY,
    });
    p.drawRectangle({ x: MARGIN_X, y: HEADER_RULE_Y, width: CONTENT_W, height: 1.6, color: accent });

    // ── Footer ──────────────────────────────────────────────────────────────
    p.drawRectangle({ x: MARGIN_X, y: FOOTER_RULE_Y, width: CONTENT_W, height: 0.6, color: HAIRLINE });

    // Contact / registration text — centred (wording unchanged). GNS Ltd / Galaxy
    // show the fax on the contact line; the LLP shows the mobile.
    const contact = f.footerShowFax && f.footerFax
      ? `t: ${f.footerTel} | f: ${f.footerFax} | e: ${f.email} | ${f.website}`
      : `t: ${f.footerTel} | m: ${f.footerMobile} | e: ${f.email} | ${f.website}`;
    const lines = [
      `${f.legalName}, Registered in England and Wales, Company Registration No: ${f.companyNumber}`,
      `${f.address}, ${f.city}, ${f.postcode}`,
      contact,
    ];
    lines.forEach((line, i) => {
      const t = sanitize(line);
      p.drawText(t, {
        x: (PAGE_W - font.widthOfTextAtSize(t, 7.2)) / 2,
        y: FOOTER_TEXT_Y - i * 9.5,
        size: 7.2,
        font,
        color: GREY,
      });
    });

    // Professional-body membership logos flank the footer text (client spec):
    // Ltd / Galaxy show ICAEW + ACCA on the left and CIOT on the right; the LLP
    // shows ACCA on the left. Membership is per-entity via f.regBodies.
    const SIDE_H = BADGE_H + 3;
    const midY = FOOTER_TEXT_Y - 9.5; // vertical centre of the 3 text lines
    const drawGroup = (imgs: PDFImage[], side: "left" | "right") => {
      if (!imgs.length) return;
      const gap = 8;
      const sized = imgs.map((im) => ({ im, w: (im.width / im.height) * SIDE_H }));
      const total = sized.reduce((s, x) => s + x.w, 0) + gap * (sized.length - 1);
      let x = side === "left" ? MARGIN_X : PAGE_W - MARGIN_RIGHT - total;
      for (const s of sized) {
        p.drawImage(s.im, { x, y: midY - SIDE_H / 2, width: s.w, height: SIDE_H });
        x += s.w + gap;
      }
    };
    const left: PDFImage[] = [];
    const right: PDFImage[] = [];
    const icaew = badgeByBody.get("ICAEW");
    const acca = badgeByBody.get("ACCA");
    const ciot = badgeByBody.get("CIOT");
    if (icaew) left.push(icaew);
    if (acca) left.push(acca);
    if (ciot) right.push(ciot);
    drawGroup(left, "left");
    drawGroup(right, "right");
  };

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    drawFurniture(page);
    y = BODY_TOP;
  };

  const need = (height: number) => {
    if (y - height < BODY_BOTTOM) newPage();
  };

  const text = (
    value: string,
    opts: { font?: PDFFont; size?: number; color?: RGB; indent?: number; gap?: number; align?: "left" | "center" | "right" } = {},
  ) => {
    const fnt = opts.font ?? font;
    const size = opts.size ?? BODY_SIZE;
    const indent = opts.indent ?? 0;
    const lines = wrap(value, fnt, size, CONTENT_W - indent);
    for (const line of lines) {
      need(LINE);
      let x = MARGIN_X + indent;
      if (opts.align === "center") x = (PAGE_W - fnt.widthOfTextAtSize(line, size)) / 2;
      else if (opts.align === "right") x = PAGE_W - MARGIN_RIGHT - fnt.widthOfTextAtSize(line, size);
      page.drawText(line, { x, y, size, font: fnt, color: opts.color ?? INK });
      y -= LINE;
    }
    y -= opts.gap ?? 0;
  };

  const bullet = (value: string) => {
    const indent = 16;
    const lines = wrap(value, font, BODY_SIZE, CONTENT_W - indent);
    lines.forEach((line, i) => {
      need(LINE);
      if (i === 0) page.drawText("•", { x: MARGIN_X, y, size: BODY_SIZE, font, color: accent });
      page.drawText(line, { x: MARGIN_X + indent, y, size: BODY_SIZE, font, color: INK });
      y -= LINE;
    });
  };

  let clauseNo = 0;
  const heading1 = (value: string) => {
    need(LINE * 2.5);
    y -= 6;
    const t = sanitize(value); // title case in serif reads more refined than all-caps
    page.drawText(t, { x: (PAGE_W - serifBold.widthOfTextAtSize(t, 18)) / 2, y, size: 18, font: serifBold, color: HEADING });
    y -= LINE * 1.5;
  };
  const heading2 = (value: string, numbered = true) => {
    need(LINE * 2.5);
    y -= 6;
    clauseNo += 1;
    const label = numbered ? `${clauseNo}. ` : "";
    const t = sanitize(label + value);
    page.drawText(t, { x: MARGIN_X, y, size: 13, font: serifBold, color: HEADING });
    y -= 4;
    // Thin rule in the firm accent — a small colour cue without the heavy red text.
    page.drawRectangle({ x: MARGIN_X, y: y - 2, width: CONTENT_W, height: 0.9, color: accent });
    y -= LINE;
  };
  const heading3 = (value: string) => {
    need(LINE * 2);
    y -= 4;
    text(value, { font: serifBold, size: BODY_SIZE + 1, color: HEADING, gap: 2 });
  };

  const renderBlocks = (blocks: Block[]) => {
    for (const b of blocks) {
      if (b.type === "h1") heading1(b.text);
      else if (b.type === "h2") heading2(b.text);
      else if (b.type === "h3") heading3(b.text);
      else if (b.type === "li") bullet(b.text);
      else text(b.text, { gap: 6 });
    }
  };

  // ── Table drawing ────────────────────────────────────────────────────────
  interface Cell { text: string; bold?: boolean; color?: RGB; align?: "left" | "right" }
  interface Col { header: string; width: number; align?: "left" | "right" }
  const drawTable = (cols: Col[], rows: Cell[][], opts: { rowBg?: (i: number) => RGB | null; fontSize?: number } = {}) => {
    /* A shade smaller than the body copy. The fee and service tables carry
       long service names and scope wording, and at the old 9.5 they wrapped to
       three lines a row and pushed the schedule onto another page. Times also
       sets a little wider than Helvetica for the same point size, so moving
       the body to a serif made this worse rather than better. */
    const size = opts.fontSize ?? 8.6;
    const pad = 6;
    // Header
    need(20);
    page.drawRectangle({ x: MARGIN_X, y: y - 16, width: CONTENT_W, height: 18, color: TABLE_HEAD_BG });
    let x = MARGIN_X;
    cols.forEach((c) => {
      const t = sanitize(c.header);
      /* Body cells wrap to their column; headers do not, and a header wider
         than its column silently overflows into the neighbouring one — which
         is how "Monthly £Annual Equivalent £" ended up printed as one run-on
         string. Shrink an oversized header to fit its own column instead.
         Widening the column is still the better fix where there is room; this
         is the floor that stops two headers ever colliding again. */
      let hsize = size;
      while (hsize > 6.5 && bold.widthOfTextAtSize(t, hsize) > c.width - pad * 2) hsize -= 0.25;
      const tx = c.align === "right" ? x + c.width - pad - bold.widthOfTextAtSize(t, hsize) : x + pad;
      page.drawText(t, { x: tx, y: y - 12, size: hsize, font: bold, color: rgb(1, 1, 1) });
      x += c.width;
    });
    y -= 20;

    rows.forEach((row, ri) => {
      const wrapped = row.map((cell, ci) => wrap(cell.text, cell.bold ? bold : font, size, cols[ci]!.width - pad * 2));
      const maxLines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = maxLines * SMALL_LINE + 6;
      need(rowH + 4);
      const bg = opts.rowBg?.(ri);
      if (bg) page.drawRectangle({ x: MARGIN_X, y: y - rowH + 4, width: CONTENT_W, height: rowH, color: bg });
      let cx = MARGIN_X;
      row.forEach((cell, ci) => {
        const col = cols[ci]!;
        const lines = wrapped[ci]!;
        const fnt = cell.bold ? bold : font;
        lines.forEach((line, li) => {
          const ty = y - 10 - li * SMALL_LINE;
          const align = cell.align ?? col.align ?? "left";
          const tx = align === "right" ? cx + col.width - pad - fnt.widthOfTextAtSize(line, size) : cx + pad;
          page.drawText(line, { x: tx, y: ty, size, font: fnt, color: cell.color ?? INK });
        });
        cx += col.width;
      });
      y -= rowH;
      page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.5, color: HAIRLINE });
    });
    y -= 10;
  };

  // ═══════════════════════════════════════════════════════════════════════
  // PAGE 1 — letterhead furniture, title, parties, fees
  // ═══════════════════════════════════════════════════════════════════════
  newPage();

  text("PRIVATE & CONFIDENTIAL", { font: bold, size: 9, color: accent });
  text(`Date: ${d.dateStr}`, { color: GREY, gap: 10, align: "right" });

  heading1("Letter of Engagement");
  text("Contract for Services", { font: serifItalic, size: 13, color: accent, align: "center", gap: 14 });

  text("Between", { font: bold, size: 8.5, color: GREY, gap: 2 });
  text(`${f.legalName.toUpperCase()} of ${f.address}, ${f.city} ${f.postcode} ('The Accountants')`, { gap: 8 });
  text("And", { font: bold, size: 8.5, color: GREY, gap: 2 });
  const clientLine = `${d.companyName.toUpperCase()}${d.clientAddress ? ` of ${d.clientAddress}` : ""}${d.companyNumber ? ` (Company No. ${d.companyNumber})` : ""} ('The Client')`;
  text(clientLine, { font: bold, gap: 6 });
  text("This fee structure and quotation is an integral part of the engagement letter.", { font: italic, size: 9.5, color: GREY, align: "center", gap: 14 });

  if (d.ch && d.ch.number) {
    text("Company Details — verified with Companies House", { font: bold, size: 9, color: INK, gap: 4 });
    text(`Company No: ${d.ch.number}`, { size: 9.5, gap: 1 });
    if (d.ch.status) text(`Status: ${d.ch.status}`, { size: 9.5, gap: 1 });
    if (d.ch.address) text(`Registered Office: ${d.ch.address}`, { size: 9.5, gap: 1 });
    if (d.ch.incorporationDate) text(`Incorporated: ${new Date(d.ch.incorporationDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`, { size: 9.5, gap: 1 });
    if (d.ch.aaDue) text(`Accounts due: ${new Date(d.ch.aaDue).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`, { size: 9.5, gap: 1 });
    if (d.ch.csDue) text(`Confirmation statement due: ${new Date(d.ch.csDue).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`, { size: 9.5, gap: 10 });
    else y -= 8;
  }

  // ── Fees — requirement 2: monthly recurring fees and one-off fees are two
  // strictly separate tables/totals. Neither table includes the "References
  // and Letters" scope row (that lives only in the Scope of Services table
  // below, and is display-only coverage text, never a charge).
  if (advice) {
    heading2("Fees", false);
    drawTable(
      [
        { header: "Service", width: CONTENT_W - 130 },
        { header: "Fee", width: 130, align: "right" },
      ],
      [
        ...adviceLines.map((l) => [{ text: l.name }, { text: `${gbp(l.price)}+VAT`, align: "right" as const }]),
        [{ text: "Total fixed fee", bold: true }, { text: `${gbp(adviceFee)}+VAT`, bold: true, align: "right" as const }],
      ],
      { rowBg: (i) => (i >= adviceLines.length ? TABLE_TOTAL_BG : i % 2 ? TABLE_ALT_BG : null) },
    );
    text("Note: 20% VAT applies to the fees above.", { font: italic, size: 8.5, color: GREY, gap: 10 });
    text("Payment", { font: bold, size: 9.5, color: INK, gap: 2 });
    text(sanitize(advicePaymentText(adviceFee)), { size: 9.5, gap: 10 });
    text("Important! Please read the contract to the last page and return to the signature section. Do not sign unless you have read and understood the contract in its entirety.", { font: bold, size: 9.5, color: accent, gap: 12 });
  } else {
  const payModeLabel = isManual ? "Monthly Invoice (manual)" : "Monthly Direct Debit";
  heading2("Fees", false);
  text(`Payment mode: ${payModeLabel}`, { font: bold, size: 9.5, color: accent, gap: 8 });

  if (monthly.length || customRecurring.length) {
    // Service rows plus any software sub-rows — the totals sit after all of them.
    const monthlyRowCount = monthly.length
      + ((d.softwareItems ?? []).filter((x) => x?.name?.trim()).length
         && monthly.some((s) => (s.id ?? "") === "software_subscription")
          ? (d.softwareItems ?? []).filter((x) => x?.name?.trim()).length
          : 0);
    const freqLabel = (fr?: LetterService["frequency"]) => (fr === "annually" ? " (annual)" : fr === "quarterly" ? " (quarterly)" : "");
    drawTable(
      [
        { header: "Recurring Service (Monthly Fees)", width: CONTENT_W - 200 },
        { header: "Monthly £", width: 90, align: "right" },
        // 110, not 90: "Annual Equivalent £" measures 90.5pt at the header
        // size and only had 84pt of usable width, so it ran left into the
        // "Monthly £" column and the two headers collided.
        { header: "Annual Equivalent £", width: 110, align: "right" },
      ],
      [
        ...monthly.flatMap((s) => {
          const row = [
            { text: `${s.name}${freqLabel(s.frequency)}` },
            { text: gbp(svcToMonthly(s)), align: "right" as const },
            { text: gbp(svcToAnnual(s)), align: "right" as const },
          ];
          /* The software subscription is one line but several products beneath
             it, each priced when the letter was built. The client was shown the
             total and had no way to see what it covered. */
          const isSoftware = (s.id ?? "") === "software_subscription";
          const parts = isSoftware ? (d.softwareItems ?? []).filter((x) => x?.name?.trim()) : [];
          return [
            row,
            ...parts.map((x) => [
              { text: `     - ${x.name}`, color: GREY },
              { text: gbp(x.price || 0), align: "right" as const, color: GREY },
              { text: gbp((x.price || 0) * 12), align: "right" as const, color: GREY },
            ]),
          ];
        }),
        // Additional fees agreed on a recurring basis belong in this table, not
        // in the one-off one — the same place the letter puts them.
        ...customRecurring.map((c) => [
          { text: c.description },
          { text: gbp(cfToMonthly(c)), align: "right" as const },
          { text: gbp(cfToAnnual(c)), align: "right" as const },
        ]),
        [
          { text: "Total monthly fee", bold: true },
          { text: gbp(totalMonthly), bold: true, align: "right" as const },
          { text: "", bold: true },
        ],
        [
          { text: "Total annual equivalent", bold: true },
          { text: "", bold: true },
          { text: gbp(totalAnnual), bold: true, align: "right" as const },
        ],
      ],
      { rowBg: (i) => (i >= monthlyRowCount ? TABLE_TOTAL_BG : i % 2 ? TABLE_ALT_BG : null) },
    );
  } else {
    text("No monthly recurring services on this engagement.", { font: italic, size: 9.5, color: GREY, gap: 10 });
  }

  const oneoffItems = [...oneoff.map((s) => ({ name: s.name, price: s.price })), ...customOneoff.map((c) => ({ name: c.description, price: c.price }))];
  if (oneoffItems.length) {
    heading2("Additional and Ad-hoc Fees", false);
    text("Fees for past due filings, catch-up work and any other additional or ad-hoc work agreed. Payable upfront — never added into the monthly or annual totals above. The scope of this work is set out in the Schedule of Services.", { font: italic, size: 9, color: GREY, gap: 6 });
    drawTable(
      [
        { header: "One-off Item", width: CONTENT_W - 110 },
        { header: "Amount £", width: 110, align: "right" },
      ],
      [
        ...oneoffItems.map((s) => [{ text: s.name }, { text: gbp(s.price), align: "right" as const }]),
        [{ text: "Total additional and ad-hoc fees (payable upfront)", bold: true }, { text: gbp(totalOneoff), bold: true, align: "right" as const }],
      ],
      { rowBg: (i) => (i >= oneoffItems.length ? TABLE_TOTAL_BG : i % 2 ? TABLE_ALT_BG : null) },
    );
  }
  /* COMPANIES HOUSE DISBURSEMENTS. This PDF — the copy that is emailed and
     archived — had no such section at all, so it showed our fee and silently
     omitted the fee the client actually pays to Companies House. It is a
     disbursement: paid on their behalf, and no VAT applies to it. */
  const chServices = [...monthly, ...oneoff].filter((s) => (s.chFee || 0) > 0);
  const chDisbursements = chServices.reduce((t, x) => t + (x.chFee || 0), 0);
  if (chServices.length) {
    heading2("Companies House Fees (Disbursements)", false);
    text("In addition to our fees above, a separate annual fee is payable to Companies House. This is a disbursement paid on the Client's behalf and no VAT applies to it.", { font: italic, size: 9, color: GREY, gap: 6 });
    drawTable(
      [
        { header: "Companies House Fee", width: CONTENT_W - 110 },
        { header: "Annual £", width: 110, align: "right" },
      ],
      [
        ...chServices.map((s) => [
          { text: `Companies House filing fee - ${s.name}` },
          { text: gbp(s.chFee || 0), align: "right" as const },
        ]),
        [{ text: "Total Companies House fees (no VAT)", bold: true }, { text: gbp(chDisbursements), bold: true, align: "right" as const }],
      ],
      { rowBg: (i) => (i >= chServices.length ? TABLE_TOTAL_BG : i % 2 ? TABLE_ALT_BG : null) },
    );
  }

  text(
    chServices.length
      ? "Note: 20% VAT applies to our fees above. Companies House fees are disbursements paid to Companies House and are NOT subject to VAT. The monthly/annual, one-off and Companies House figures are separate totals - they are not added together."
      : "Note: 20% VAT applies to all fees above. The monthly/annual figures and the one-off figure are separate totals — they are not added together.",
    { font: italic, size: 8.5, color: GREY, gap: 10 },
  );

  if (isManual) {
    text("Payment — Monthly Invoice", { font: bold, size: 9.5, color: INK, gap: 2 });
    text("The Client's fees are invoiced monthly and are payable within 14 days of the invoice date. Fees for one-off and ad-hoc work are invoiced on completion and payable upfront. No Direct Debit mandate is required for this engagement.", { size: 9.5, gap: 10 });
  } else {
    text("Direct Debit — GoCardless Mandate", { font: bold, size: 9.5, color: INK, gap: 2 });
    text(`The Client's fees are collected by GoCardless Direct Debit. By signing this contract the Client authorises ${f.name} to collect fees using GoCardless direct debit and authorises the use of the bank details provided at signing for direct debit setup on the Client's behalf. Payments are protected by the Direct Debit Guarantee.`, { size: 9.5, gap: 10 });
  }

  text("Important! Please read the contract to the last page and return to the signature section. Do not sign unless you have read and understood the contract in its entirety.", { font: bold, size: 9.5, color: accent, gap: 12 });

  text("Services not covered below will be as per our Schedule of Service Charges (SSC) included in Annex A of this contract (last page).", { font: bold, size: 9, gap: 4 });
  if (scopeRows.length) {
    drawTable(
      [
        { header: "Scope of Services", width: CONTENT_W * 0.32 },
        { header: "Coverage Threshold", width: CONTENT_W * 0.36 },
        { header: "Fee Exceeding Scope", width: CONTENT_W * 0.32 },
      ],
      scopeRows.map((r) => [{ text: r.service, bold: true }, { text: r.threshold }, { text: r.excess }]),
      { rowBg: (i) => (i % 2 ? TABLE_ALT_BG : null), fontSize: 9 },
    );
  }
  } // end of the ongoing-compliance fee section

  need(LINE);
  page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.6, color: HAIRLINE });
  y -= 14;

  // ═══════════════════════════════════════════════════════════════════════
  // Main letter body — clauses copied verbatim from buildLetterHtml()
  // ═══════════════════════════════════════════════════════════════════════
  text(terms.principals, { font: bold, gap: 1 });
  text(d.clientName || d.companyName, { font: bold, gap: 1 });
  if (d.utr) text(`UTR: ${d.utr}`, { size: 9.5, color: GREY, gap: 2 });
  text("Dear Sir/s", { gap: 8 });
  for (const p of (advice ? adviceIntroHtml(d.adviceSummary) : introText).split(/<\/p>\s*<p>|<p>|<\/p>/i).map((s) => s.trim()).filter(Boolean)) {
    text(decodeEntities(p.replace(/<[^>]+>/g, "")), { gap: 8 });
  }
  const ethicsBody = regBody === "ICAEW"
    ? "Code of Ethics of the Institute of Chartered Accountants in England and Wales (ICAEW)"
    : "ethical guidelines of the Association of Chartered Certified Accountants (ACCA)";
  const ethicsLink = regBody === "ACCA" ? " or at www.accaglobal.com" : " or at www.icaew.com";
  text(`We are bound by the ${ethicsBody} and accept instructions to act for you on the basis that we will act in accordance with those ethical guidelines. A copy of these guidelines can be viewed at our offices on request${ethicsLink}.`, { gap: 10 });

  heading2("Period of engagement");
  text("This letter is effective from the date signed.", { gap: 6 });
  text("We will deal with matters arising in respect of periods prior to the above date as appropriate should there be any such requirement.", { gap: 8 });

  /* The shared clauses (lib/letter-clauses.ts), in the same places as the HTML letter. */
  const clause = (c: Clause, level: 2 | 3) => {
    if (level === 2) heading2(c.heading); else heading3(c.heading);
    for (const p of c.paras) text(sanitize(p.lead ? `${p.lead} ${p.text}` : p.text), { gap: 6 });
  };
  clause(whoDoesTheWork(f, d.dataTerms), 2);

  heading2("Scope of services to be provided");
  /* The plain description of the work, in the same place as in the HTML
     letter: part of the instructions, not a term that overrides the letter. */
  const workDescription = (d.workDescription ?? "").trim();
  if (advice) {
    text("The work we will carry out, and our fee for it, are set out in Schedule A.", { gap: 8 });
  } else if (workDescription) {
    heading3("Description of the work");
    text("As discussed with you, the work we will carry out is as follows.", { gap: 6 });
    workDescription
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((para) => text(sanitize(para.replace(/\n/g, " ")), { gap: 6 }));
  }
  heading3("Our responsibility to you");
  text("We have set out the agreed scope and objectives of your instructions within this letter of engagement. Any subsequent changes will be discussed with you and where appropriate a new letter of engagement will be agreed. We shall proceed on the basis of the instructions we have received from you and will rely on you to tell us as soon as possible if anything occurs which renders any information previously given to us as incorrect or inaccurate. We shall not be responsible for any failure to advise or comment on any matter that falls outside the specific scope of your instructions. We cannot accept any responsibility for any event, loss or situation unless it is one against which it is the expressed purpose of these instructions to provide protection.", { gap: 8 });
  heading3("Your responsibility to us");
  text("The advice that we give can only be as good as the information on which it is based. In so far as that information is provided by you, or by third parties with your permission, your responsibility arises as soon as possible if any circumstances or facts alter, as any alteration may have a significant impact on the advice given. If the circumstances change therefore or your needs alter, advise us of the alteration as soon as possible in writing.", { gap: 8 });
  /* Which duties apply depends on the client: an advice letter states the
     basis of the advice; a company or LLP gets the Companies Act block; anyone
     else gets their Self Assessment duties. The PDF used to print the
     Companies Act block for every client, unlike the online letter. */
  if (advice) {
    renderBlocks(htmlToBlocks(adviceBasisHtml()));
  } else if (!isCompanyClient) {
    renderBlocks(htmlToBlocks(nonCompanyDutiesHtml(d.clientType)));
  } else {
  heading3("Statutory responsibilities");
  text("As directors of the company, you are required by statute to prepare accounts (financial statements) for each financial year, which give a true and fair view of the state of affairs of the company and of its profit or loss for that period. In preparing those accounts you must:", { gap: 4 });
  bullet("Select suitable accounting policies and then apply them consistently.");
  bullet("Make judgements and estimates that are reasonable and prudent.");
  bullet("Prepare the accounts on the going concern basis unless it is not appropriate to presume that the company will continue in business.");
  y -= 4;
  text("You have engaged us to prepare the accounts on your behalf.", { gap: 8 });
  text("It is your responsibility to keep proper accounting records that disclose with reasonable accuracy at any particular time the financial position of the company. It is also your responsibility to safeguard the assets of the company and to take reasonable steps for the prevention of and detection of fraud and other irregularities with an appropriate system of internal controls.", { gap: 8 });
  text("You are responsible for determining whether, in respect of the year concerned, the company meets the conditions for exemption from an audit set out in section 477 of the Companies Act 2006, and for determining whether, in respect of the year, the exemption is not available for any of the reasons set out in section 478 of the Companies Act 2006.", { gap: 8 });
  text("You are also responsible for making available to us, as and when required, all the company's accounting records and all other relevant records and related information, including minutes of management and shareholders' meetings.", { gap: 8 });
  text("You will also be responsible for:", { gap: 4 });
  bullet("Maintaining records of all receipts and payments of cash.");
  bullet("Maintaining records of invoices issued and received.");
  bullet("Reconciling balances monthly/annually with the bank statements.");
  bullet("Preparing details of the following at the year-end: stocks and work in progress; fixed assets; amounts owing to suppliers; amounts owing by customers; and accruals and prepayments.");
  y -= 4;
  text("Our work will not be an audit of the accounts in accordance with International Standards on Auditing (UK and Ireland). Accordingly, we shall not seek any independent evidence to support the entries in the accounting records, or to prove the existence, ownership or valuation of assets or completeness of income, liabilities or disclosure in the accounts. Nor shall we assess the reasonableness of any estimates or judgements made in the preparation of the accounts. Consequently, our work will not provide any assurance that the accounting records are free from material misstatement, irregularities or error.", { gap: 8 });
  text("As part of our normal procedures we may request you to provide written confirmation of any oral information and explanations given to us during the course of our work.", { gap: 8 });
  text("We have a professional duty to compile accounts that conform with generally accepted accounting principles. The accounts of a limited company are required to comply with the disclosure requirements of the Companies Act 2006 and applicable accounting standards. Where we identify that the accounts do not conform to accepted accounting principles or standards, we will inform you and suggest amendments be put through the accounts before being published. We have a professional responsibility not to allow our name to be associated with accounts that may be misleading. In extreme cases, where this matter cannot be resolved, we will withdraw from the engagement and notify you in writing of the reasons.", { gap: 8 });
  text("Should you instruct us to carry out any alternative report it will be necessary for us to issue a separate letter of engagement.", { gap: 8 });
  heading3("Our service to you");
  text("We will not be carrying out any audit work as part of this assignment and accordingly will not verify the assets and liabilities of the company, nor the items of expenditure and income. To carry out an audit would entail additional work to comply with International Standards on Auditing so that we could report on the truth and fairness of the financial statements. We would also like to emphasise that we cannot undertake to discover any shortcomings in your systems or irregularities on the part of your employees.", { gap: 8 });
  text("If an audit of the accounts is required, you will need to notify us in writing. Should our work indicate that the company is not entitled to exemption from an audit of the accounts, we will inform you. If we decide to undertake an audit assignment at your request, a separate engagement letter will be required.", { gap: 8 });
  text("We will attach to the accounts a report developed by the Consultative Committee of Accountancy Bodies (CCAB) which explains what work has been done by us, the professional requirements we have to fulfil and the standard to which the work has been carried out. To ensure that anyone reading the accounts is aware that we have not carried out an audit, we will attach to the accounts a report stating this fact.", { gap: 8 });
  text("The intended users of the report are the directors. The report will be addressed to the directors.", { gap: 8 });
  text("Once we have issued our report we have no further direct responsibility in relation to the accounts for that financial year. However, we expect that you will inform us of any material event occurring between the date of our report and that of the annual general meeting that may affect the accounts.", { gap: 8 });
  }
  heading3("Limitation of liability");
  text("We specifically draw your attention to the limitation of liability paragraphs in our standard terms and conditions which set out the basis on which we limit our liability to you and to others. You should read this in conjunction with the limitation of third party rights paragraphs in our standard terms and conditions which exclude liability to third parties. These are important provisions which you should read and consider carefully.", { gap: 8 });
  text("There are no third parties that we have agreed should be entitled to rely on the work done pursuant to this engagement letter.", { gap: 8 });

  heading2("Other services");
  text("You may request that we provide other services from time to time. If these services will exceed £200, we will issue a separate letter of engagement and scope of work to be performed accordingly.", { gap: 8 });
  text("Because rules and regulations frequently change you must ask us to confirm any advice already given if a transaction is delayed or a similar transaction is to be undertaken.", { gap: 8 });

  /* The printed copy is signed by hand, so it must not tell the reader the
     contract "is executed by electronic signature" and that they sign it by
     typing their name into a box — there is no box on paper, and the clause
     would contradict the wet signature they are about to give. Same legal
     footing, described as it actually happens. */
  if (!d.signedName && d.paperSignatureBlock) {
    heading2("Signature");
    text("This copy of the contract is provided for signature by hand. Please sign and date the signature block at the end of this letter and return it to us; the signed original will be retained on your file and a copy provided to you for your records. Where a contract is instead signed electronically, an electronic signature (including a typed name entered with intent to sign) is equally valid and binding in England and Wales under the Electronic Communications Act 2000, the Electronic Identification and Trust Services for Electronic Transactions Regulations 2016 (UK eIDAS) and the Law Commission's 2019 Statement on the Electronic Execution of Documents.", { gap: 8 });
  } else {
  heading2("Electronic signature");
  text("This contract is executed by electronic signature. In accordance with the Electronic Communications Act 2000, the Electronic Identification and Trust Services for Electronic Transactions Regulations 2016 (UK eIDAS) and the Law Commission's 2019 Statement on the Electronic Execution of Documents, an electronic signature (including a typed name entered with intent to sign) is legally valid and binding in England and Wales. By typing their name in the signature box and submitting, the signatory confirms their intention to be bound by this contract. A tamper-evident audit record (signatory, date and time, network address and document fingerprint) is retained with the signed copy, and a copy of the signed contract is provided to the Client for their records.", { gap: 8 });
  }

  heading2("Data Protection");
  text(`We comply with the provisions of the ${gdpr.full} when processing personal data about you, your directors and employees and your/their family.`, { gap: 6 });
  text("Processing means:", { gap: 4 });
  bullet("obtaining, recording or holding personal data; or");
  bullet("carrying out any operation or set of operations on personal data, including collecting and storage, organising, adapting, altering, using, disclosure (by any means) or removing (by any means) from the records manual and digital.");
  y -= 4;
  text("The information we obtain, process, use and disclose will be necessary for:", { gap: 4 });
  bullet("the performance of the contract");
  bullet("to comply with our legal and regulatory compliance and crime prevention");
  bullet("contacting you with details of other services where you have consented to us doing so");
  bullet("other legitimate interests relating to protection against potential claims and disciplinary action against us.");
  y -= 4;
  text("This includes, but is not limited to, purposes such as updating and enhancing our client records, analysis for management purposes and statutory returns.", { gap: 8 });
  text(`In regard to our professional obligations we are a member firm of the ${regBody}. Under the ethical and regulatory rules of ${regBody}, we are required to allow access to client files and records for the purpose of maintaining our membership of this body.`, { gap: 8 });
  text("Further details on the processing of data are contained in our privacy notice, which should be read alongside these terms and conditions.", { gap: 8 });
  if (!minimum) clause(howWeLookAfterYourData(f, d.dataTerms), 3);
  heading3(`Requirements of the Data Protection Act (DPA) 2018 and the ${gdpr.full}`);
  text(`The DPA 2018 and ${gdpr.short} set out a number of requirements in relation to the processing of personal data.`, { gap: 8 });
  text(`Here at ${f.name}, we take your privacy and the privacy of the information we process seriously. We will only use your personal information and the personal information you give us access to under this contract to administer your account and to provide the services you have requested from us. Bank details provided for the Direct Debit mandate are used solely for that purpose and are transmitted securely to our payment provider.`, { gap: 8 });
  heading3("(a) Continuity arrangements");
  text("Please note that we have arrangements in place for an alternate to deal with matters in the event of permanent incapacity or illness. This provides protection to you in the event that we cannot act on your behalf, and in signing this letter you agree to the alternate having access to all of the information we hold in order to make initial contact with you and agree the work to be undertaken during any incapacity. You can choose to appoint another agent at that stage if you wish.", { gap: 8 });
  heading3("(b) Secure communications and transfer of data");
  text("We will communicate or transfer data using the following:", { gap: 4 });
  bullet("Post/hard-copy documents [by normal or recorded delivery]");
  bullet("Password-protected attachments in emails");
  bullet("Encrypted emails");
  bullet("Secure cloud-based software for electronic signature");
  bullet("Emails *");
  bullet("Social media - Text, Viber, Whatsapp");
  y -= 4;
  text("* If you require us to correspond with you by email that is not encrypted or password protected, you also accept the risks associated with this form of communication.", { gap: 8 });
  heading3("(c) Other services — contact preferences");
  text("From time to time we would like to contact you with details of other services we provide. Your chosen contact preferences are recorded in the acceptance section of this contract.", { gap: 8 });

  clause(identityChecks(f, d.clientType, d.dataTerms), 2);
  if (cancel) clause(cancel, 2);

  /* Terms agreed with this client specifically, immediately before the
     agreement clause — the same position as in the HTML letter, so the two
     renderings of the same contract say the same things in the same order. */
  const specialTerms = (d.specialTerms ?? "").trim();
  if (specialTerms) {
    heading2("Specific terms agreed with you");
    text(
      "The following has been agreed with you and forms part of this engagement. Where it differs from anything stated elsewhere in this letter, the following applies.",
      { gap: 6 },
    );
    specialTerms
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((para) => text(sanitize(para.replace(/\n/g, " ")), { gap: 6 }));
  }

  heading2("Agreement of terms");
  for (const p of closingText.split(/<\/p>\s*<p>|<p>|<\/p>/i).map((s) => s.trim()).filter(Boolean)) {
    text(decodeEntities(p.replace(/<[^>]+>/g, "")), { gap: 8 });
  }

  // ── Signature ────────────────────────────────────────────────────────────
  need(120);
  text("Yours sincerely,", { gap: 6 });
  if (signature) {
    const h = 42;
    const w = Math.min((signature.width / signature.height) * h, 180);
    need(h + 8);
    y -= h;
    page.drawImage(signature, { x: MARGIN_X, y, width: w, height: h });
    y -= 6;
  } else {
    y -= 28;
  }
  page.drawRectangle({ x: MARGIN_X, y: y + 6, width: 150, height: 0.6, color: HAIRLINE });
  y -= 4;
  text(partner, { font: bold, size: 11.5, gap: 1 });
  if (PARTNER_DESIGNATIONS[partner]) text(PARTNER_DESIGNATIONS[partner]!, { font: italic, size: 9, color: accent, gap: 1 });
  text(`Partner, ${f.legalName}`, { size: 9.5, color: GREY, gap: 8 });
  text("I/We confirm that I/we have read and understood the contents of this letter and related terms and conditions and agree that it accurately reflects my/our fair understanding of the services that I/we require you to undertake.", { gap: 10 });
  if (advice) text(sanitize(adviceAcceptanceText(adviceFee)), { gap: 10 });

  // ── The client's executed signature (SIGNED copy only) ────────────────────
  // Rendered as a real signature on the contract itself — blue handwriting over
  // a signature rule — so the document reads as signed at a glance. The green
  // audit stamp underneath carries the e-signature evidence.
  if (d.signedName) {
    need(150);
    text("Agreed and accepted for and on behalf of the Client:", { size: 10, color: GREY, gap: 4 });

    /* If the client drew their signature or uploaded a scan of one, that is
       their signature and it is what belongs on the contract. This PDF is the
       copy that gets emailed and archived, so rendering the typed name here
       while the on-screen letter showed their drawing meant the two versions
       of the same signed document did not match. */
    const sigSize = 28;
    const paper = d.signedOnPaper ?? null;
    const drawn = (!paper && d.signedImage) ? await embedDataUri(pdf, d.signedImage) : null;
    if (paper) {
      /* Nothing is drawn where a signature would go. Rendering the name in
         handwriting here would show a signature that was never made in this
         system, on a document we email and archive as the signed copy. */
      y -= 16;
      page.drawText(sanitize("[ Signed by hand on the printed copy ]"), {
        x: MARGIN_X, y, size: 11, font: italic, color: GREY,
      });
    } else if (drawn) {
      // Fit inside the signature rule, keeping the aspect ratio.
      const maxW = 200, maxH = 46;
      const scale = Math.min(maxW / drawn.width, maxH / drawn.height, 1);
      const w = drawn.width * scale, h = drawn.height * scale;
      y -= h;
      page.drawImage(drawn, { x: MARGIN_X, y, width: w, height: h });
    } else {
      y -= sigSize;
      page.drawText(sanitize(d.signedName), {
        x: MARGIN_X, y, size: sigSize, font: script, color: rgb(0.10, 0.24, 0.63),
      });
    }
    y -= 8;
    page.drawRectangle({ x: MARGIN_X, y, width: 220, height: 0.6, color: HAIRLINE });
    y -= 14;
    text(sanitize(d.signedName), { font: bold, size: 10.5, gap: 1 });
    const clientLabel = `${d.clientName || d.companyName}${d.companyNumber ? ` (Company No. ${d.companyNumber})` : ""}`;
    text(`For and on behalf of ${clientLabel}`, { size: 9.5, color: GREY, gap: 1 });
    const signedDate = d.signedAt
      ? new Date(d.signedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
      : d.dateStr;
    text(`Date: ${signedDate}`, { size: 9.5, color: GREY, gap: 10 });

    // Evidence stamp. What it claims depends on what actually happened.
    const boxH = 44;
    need(boxH + 8);
    if (paper) {
      page.drawRectangle({
        x: MARGIN_X, y: y - boxH, width: CONTENT_W, height: boxH,
        color: rgb(0.96, 0.95, 0.90), borderColor: rgb(0.62, 0.56, 0.42), borderWidth: 0.9,
      });
      const sx = MARGIN_X + 12;
      let sy = y - 15;
      page.drawText(sanitize("SIGNED ON PAPER - wet-signed original held on file"), {
        x: sx, y: sy, size: 9.5, font: serifBold, color: rgb(0.35, 0.28, 0.10),
      });
      sy -= 14;
      const recordedWhen = new Date(paper.recordedAt).toLocaleString("en-GB", {
        day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
      });
      page.drawText(
        sanitize(`Recorded by ${paper.recordedBy} on ${recordedWhen}. This copy is a record of that signature, not an electronic signature.`),
        { x: sx, y: sy, size: 8, font, color: GREY },
      );
    } else {
      page.drawRectangle({
        x: MARGIN_X, y: y - boxH, width: CONTENT_W, height: boxH,
        color: rgb(0.91, 0.96, 0.92), borderColor: rgb(0.36, 0.66, 0.46), borderWidth: 0.9,
      });
      const sx = MARGIN_X + 12;
      let sy = y - 15;
      page.drawText(sanitize("SIGNED - Electronically executed"), { x: sx, y: sy, size: 9.5, font: serifBold, color: rgb(0.09, 0.42, 0.24) });
      sy -= 14;
      const when = d.signedAt
        ? new Date(d.signedAt).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
        : "";
      const meta = [`Signed by ${d.signedName}`, when && `Date: ${when}`, d.signedIp && `IP: ${d.signedIp}`].filter(Boolean).join("     ");
      if (meta) page.drawText(sanitize(meta), { x: sx, y: sy, size: 8, font, color: GREY });
    }
    y -= boxH + 8;
  }


  need(LINE);
  page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.6, color: HAIRLINE });
  y -= 16;

  // ═══════════════════════════════════════════════════════════════════════
  // Schedule of services / Terms of business / Privacy notice — sourced from
  // the same functions the HTML letter uses, so the wording is verbatim.
  // ═══════════════════════════════════════════════════════════════════════
  heading1("Schedule of Services");
  text("This section provides a full explanation of the services you have engaged us to carry out, and should be read in conjunction with the engagement letter and the terms and conditions of business. Only the services listed in these schedules are included within the scope of our instructions.", { gap: 10 });
  renderBlocks(htmlToBlocks(advice ? adviceScheduleHtml({ title: adviceTitle(adviceLines), description: d.workDescription, total: adviceFee, regBody }) : schedulesHtml));

  y -= 6;
  need(LINE);
  page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.6, color: HAIRLINE });
  y -= 16;
  renderBlocks(htmlToBlocks(termsHtml));

  y -= 6;
  need(LINE);
  page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.6, color: HAIRLINE });
  y -= 16;
  renderBlocks(htmlToBlocks(privacyHtml));

  // ── Annex A — Schedule of Service Charges ──────────────────────────────────
  if (showAnnexA) {
    y -= 6;
    need(LINE);
    page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_W, height: 0.6, color: HAIRLINE });
    y -= 16;
    heading2("Annex A: Schedule of Service Charges (SSC)", false);
    text("Ad-hoc and specialist services not included in your monthly fee are charged as follows:", { font: italic, size: 9, color: GREY, gap: 10 });

    text("Self-Assessment (SA) Tax Return (SATR)", { font: bold, size: 9.5, color: accent, gap: 4 });
    drawTable(
      [
        { header: "Service", width: CONTENT_W - 180 },
        { header: "Single", width: 90, align: "right" },
        { header: "Couple", width: 90, align: "right" },
      ],
      [
        ["Buy to Let SA Filing", "£250+VAT", "£350+VAT"],
        ["Director and other SA (Salary, Dividend)", "£200+VAT", "£375+VAT"],
        ["Sole Trader (Self Employed with GNS to do bookkeeping)", "£350+VAT", "NA"],
        ["Change of Beneficial Ownership for Rental Property Owners", "£500+VAT (New)", "£400+VAT (Existing)"],
      ].map(([a, b, c]) => [{ text: a! }, { text: b!, align: "right" as const }, { text: c!, align: "right" as const }]),
      { rowBg: (i) => (i % 2 ? TABLE_ALT_BG : null) },
    );

    text("MTD Filing for Self-Assessment and Annual Summary", { font: bold, size: 9.5, color: accent, gap: 4 });
    drawTable(
      [
        { header: "Service", width: CONTENT_W - 180 },
        { header: "Single", width: 90, align: "right" },
        { header: "Couple", width: 90, align: "right" },
      ],
      [
        ["Quarterly", "£75+VAT / quarter", "£150+VAT / quarter"],
        ["Annual Summary Filing", "Free", "Free"],
        ["BTL / SA Filing (same as above)", "£250+VAT", "£350+VAT"],
        ["Total Fee for SA Filing when MTD comes to full force", "£550+VAT", "£850+VAT"],
      ].map(([a, b, c]) => [{ text: a! }, { text: b!, align: "right" as const }, { text: c!, align: "right" as const }]),
      { rowBg: (i) => (i % 2 ? TABLE_ALT_BG : null) },
    );

    text("Compliance & Tax Registration Services", { font: bold, size: 9.5, color: accent, gap: 4 });
    drawTable(
      [
        { header: "Service", width: CONTENT_W - 300 },
        { header: "Companies House", width: 100, align: "right" },
        { header: "GNS Fee", width: 70, align: "right" },
        { header: "VAT", width: 60, align: "right" },
        { header: "Total", width: 70, align: "right" },
      ],
      [
        ["Company Registration", "£100.00", "£125.00", "£25.00", "£250.00"],
        ["Company Registration — Same Day", "£156.00", "£200.00", "£40.00", "£396.00"],
        ["Change of Name", "£20.00", "£75.00", "£15.00", "£110.00"],
        ["Same Day Change of Name", "£85.00", "£150.00", "£30.00", "£265.00"],
        ["Confirmation Statement Filing", "£50.00", "£50.00", "£10.00", "£110.00"],
        ["Voluntary Strike Off DS01", "£14.00", "£100.00", "£20.00", "£134.00"],
        ["Charge Registration", "£15.00", "£50.00", "£10.00", "£75.00"],
        ["Certificate of Good Standing", "£15.00", "£50.00", "£10.00", "£75.00"],
        ["Certificate of Good Standing — Express", "£50.00", "£75.00", "£15.00", "£140.00"],
        ["Shareholding Changes", "—", "£50.00", "£10.00", "£60.00"],
        ["Director Appointment / Termination", "—", "£50.00", "£10.00", "£60.00"],
        ["Company / Directors' Address Changes", "—", "£50.00", "£10.00", "£60.00"],
        ["Companies House Identity Verification", "—", "£75.00", "£15.00", "£90.00"],
        ["Reference Letters and Forms", "—", "£100.00", "£20.00", "£120.00"],
        ["PAYE Registration", "—", "£100.00", "£20.00", "£120.00"],
        ["VAT Registration", "—", "£75.00", "£15.00", "£90.00"],
        ["Self-Assessment Registration", "—", "£100.00", "£20.00", "£120.00"],
      ].map(([a, b, c, e, g]) => [{ text: a! }, { text: b!, align: "right" as const }, { text: c!, align: "right" as const }, { text: e!, align: "right" as const }, { text: g!, align: "right" as const }]),
      { rowBg: (i) => (i % 2 ? TABLE_ALT_BG : null), fontSize: 8.5 },
    );

    text("Subscription Based Services", { font: bold, size: 9.5, color: accent, gap: 4 });
    drawTable(
      [
        { header: "Service", width: CONTENT_W - 120 },
        { header: "Amount", width: 120, align: "right" },
      ],
      [
        ["Registered Office Address", "£20+VAT (Monthly)"],
        ["QuickBooks Subscription", "£25+VAT (Monthly)"],
      ].map(([a, b]) => [{ text: a! }, { text: b!, align: "right" as const }]),
      { rowBg: (i) => (i % 2 ? TABLE_ALT_BG : null) },
    );
  }

  // ── e-Sign Certificate of Completion (SIGNED copy) ─────────────────────────
  // Adobe Sign-style audit trail appended as the final page, so the archived and
  // client-presented signed copy is a complete, tamper-evident e-signed record.
  if (d.audit) {
    const a = d.audit;
    const fmt = (iso?: string | null) =>
      iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London" }) + " (UK)" : "";
    newPage();

    const badgeH = 42;
    need(badgeH + 12);
    page.drawRectangle({
      x: MARGIN_X, y: y - badgeH, width: CONTENT_W, height: badgeH,
      color: rgb(0.94, 0.98, 0.95), borderColor: rgb(0.36, 0.66, 0.46), borderWidth: 1,
    });
    page.drawText(sanitize("e-Sign Audit Trail — Certificate of Completion"), {
      x: MARGIN_X + 12, y: y - 18, size: 12.5, font: serifBold, color: rgb(0.09, 0.42, 0.24),
    });
    page.drawText(
      sanitize("This contract was executed by electronic signature. The audit record below forms part of the signed document."),
      { x: MARGIN_X + 12, y: y - 31, size: 7.8, font, color: rgb(0.13, 0.4, 0.24) },
    );
    y -= badgeH + 16;

    heading2("Agreement history", false);
    const events: Array<[string, string | null | undefined]> = [
      [`Document created by ${a.firmName ?? f.legalName}`, a.createdAtIso],
      [`Document emailed to ${a.signerEmail} for signature`, a.emailedAtIso ?? a.createdAtIso],
      [`Document viewed by ${a.signerEmail}`, a.firstViewedAtIso],
      [`Document e-signed by ${a.signatureName}`, a.signedAtIso],
      ["Agreement completed", a.signedAtIso],
    ];
    for (const [label, whenIso] of events) {
      if (!whenIso) continue;
      need(24);
      page.drawRectangle({ x: MARGIN_X, y: y - 9, width: 2, height: 20, color: rgb(0.8, 0.82, 0.86) });
      page.drawText(sanitize(label), { x: MARGIN_X + 8, y, size: 8.5, font: bold, color: INK });
      y -= 10.5;
      page.drawText(sanitize(fmt(whenIso)), { x: MARGIN_X + 8, y, size: 7.5, font, color: GREY });
      y -= 13;
    }
    y -= 6;

    heading2("Signature details", false);
    const rows: Array<[string, string | undefined]> = [
      ["Signatory (typed signature)", a.signatureName],
      ["Signatory email", a.signerEmail],
      ["Signing on behalf of", `${a.companyName}${a.companyNumber ? ` (Company No. ${a.companyNumber})` : ""}`],
      ["Date & time (UTC)", a.signedAtIso ? new Date(a.signedAtIso).toISOString() : undefined],
      ["Date & time (UK)", fmt(a.signedAtIso)],
      ["Network (IP) address", a.ipAddress],
      ["Document fingerprint (SHA-256)", a.documentSha256],
      ["Direct Debit mandate", a.ddSummary ?? undefined],
      ["Transaction ID", a.token ? `GNS-${a.token.substring(0, 20).toUpperCase()}` : undefined],
    ];
    const labelW = CONTENT_W * 0.34;
    for (const [k, v] of rows) {
      if (!v) continue;
      const valLines = wrap(sanitize(v), font, 8, CONTENT_W - labelW - 4);
      const rowH = Math.max(valLines.length * 10.5, 12);
      need(rowH + 3);
      page.drawText(sanitize(k), { x: MARGIN_X, y, size: 8, font: bold, color: rgb(0.23, 0.27, 0.33) });
      let vy = y;
      for (const vl of valLines) {
        page.drawText(vl, { x: MARGIN_X + labelW, y: vy, size: 8, font, color: INK });
        vy -= 10.5;
      }
      y -= rowH;
      page.drawRectangle({ x: MARGIN_X, y: y + 3, width: CONTENT_W, height: 0.4, color: rgb(0.93, 0.93, 0.94) });
      y -= 5;
    }
    y -= 8;

    text(
      "Legal notice: signed electronically under the Electronic Communications Act 2000, the UK eIDAS Regulations (SI 2016/696) and the Law Commission's 2019 Statement on the Electronic Execution of Documents. The signatory verified their email against the address the signing link was issued to and confirmed intent to be bound before signing. The fingerprint is the SHA-256 hash of the contract at the point of signature; any later alteration produces a different fingerprint. Personal data is processed under UK GDPR Art. 6(1)(b) and (c).",
      { size: 7.2, color: GREY },
    );
  }

  /* ── Blank signature block, for a copy that will be printed and signed ─────
     Only on the UNSIGNED download. The printed contract previously carried the
     firm's signature and no space whatsoever for the client's, so anyone who
     asked to sign on paper was handed a document they could not sign. Ruled
     lines for signature, name and date, in the same order as the executed copy
     so the two read alike. */
  if (!d.signedName && d.paperSignatureBlock) {
    // ~195pt of rules, labels and the closing note, reserved in one go so the
    // block never splits with the signature line on one page and the name on
    // the next.
    need(210);
    text("Agreed and accepted for and on behalf of the Client:", { size: 10, color: GREY, gap: 14 });

    const ruleW = 250;
    const rule = (label: string, gapAfter: number) => {
      need(34);
      page.drawRectangle({ x: MARGIN_X, y, width: ruleW, height: 0.6, color: HAIRLINE });
      y -= 11;
      page.drawText(sanitize(label), { x: MARGIN_X, y, size: 8.5, font, color: GREY });
      y -= gapAfter;
    };

    y -= 26; // room to sign above the first rule
    rule("Signature", 26);
    rule("Name (please print)", 26);

    const clientLabel = `${d.clientName || d.companyName}${d.companyNumber ? ` (Company No. ${d.companyNumber})` : ""}`;
    rule("Position held", 26);
    rule("Date", 10);

    text(`For and on behalf of ${clientLabel}`, { size: 9, color: GREY, gap: 12 });
    text(
      "Please sign, date and return this page to us. A signed copy will be added to your file.",
      { size: 8.5, color: GREY, gap: 10 },
    );
  }

  /* HMRC form 64-8.
     The explanation goes on our own page, in our own layout, immediately
     before the form — so the client reads what they are authorising before
     they reach it. The form itself is appended below, AFTER page numbering,
     because HMRC's three pages are their document and we do not write our
     furniture onto them. */
  if (d.form648) {
    newPage();
    heading1("HMRC Form 64-8 — Authorising your agent");
    text(
      `This engagement means we act as your agent for your taxes. The HMRC form 64-8 on the following pages says the same thing to HMRC, and is what allows them to deal with us on your behalf.`,
      { gap: 6 },
    );
    text(
      `By signing this contract you authorise ${sanitize(f.legalName)} to act as your tax agent for the taxes ticked on that form.`,
      { gap: 6 },
    );
    text(
      "If there are any taxes you do not want us to act as an agent for, please untick the relevant boxes on the form as appropriate before you sign.",
      { gap: 10 },
    );

    const ticked = FORM_648_TAX_LABELS.filter((t) => d.form648!.taxes[t.key]);
    heading2("Taxes covered by this authorisation", false);
    if (ticked.length === 0) {
      /* Should not happen — the wizard blocks it and the signing page blocks it
         — but if it ever does, say so plainly rather than print an empty list
         that reads as though everything is covered. */
      text("None currently ticked. This form would not authorise us for any tax.", {
        font: italic,
        color: GREY,
        gap: 8,
      });
    } else {
      ticked.forEach((t) => bullet(t.label));
      y -= 6;
    }

    const excluded = FORM_648_TAX_LABELS.filter((t) => !d.form648!.taxes[t.key]);
    if (excluded.length) {
      text(`Not included: ${excluded.map((t) => t.label).join(", ")}.`, {
        size: 9.5,
        color: GREY,
        gap: 8,
      });
    }

    text(
      "Your signature on this contract is applied to the form 64-8 overleaf, together with the date you signed. You do not need to sign it separately.",
      { size: 9.5, color: GREY },
    );
  }

  // Page numbers, once the total is known.
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = sanitize(`Page ${i + 1} of ${pages.length}`);
    p.drawText(label, {
      x: PAGE_W - MARGIN_RIGHT - font.widthOfTextAtSize(label, 7),
      y: FOOTER_RULE_Y + 6,
      size: 7,
      font,
      color: GREY,
    });
  });

  /* The form itself, appended after numbering so nothing of ours is drawn on
     HMRC's pages. Imported lazily: the template is ~1.5MB and every engagement
     letter would otherwise carry the cost of loading it, 64-8 or not. */
  if (d.form648) {
    const { appendForm648 } = await import("./form-648-pdf");
    await appendForm648(pdf, {
      firm: f,
      clientName: d.clientName || d.directorName || "",
      companyName: d.companyName,
      address: d.clientAddress,
      // The letter carries one address string; the form has a separate postcode
      // box, so it is lifted off the end of the address.
      postcode: null,
      companyNumber: d.companyNumber,
      utr: d.utr,
      taxes: d.form648.taxes,
      /* A paper signature is not drawn here for the same reason it is not drawn
         on the contract: no signature was made in this system, and this form
         goes to HMRC. It prints unsigned, to be signed by hand alongside. */
      signedName: d.signedOnPaper ? null : d.signedName,
      signedImage: d.signedOnPaper ? null : d.signedImage,
      signedAt: d.signedAt,
      auditRef: d.audit?.documentSha256 ? d.audit.documentSha256.slice(0, 12).toUpperCase() : (d.audit?.token ?? null),
      specimen: d.specimen,
    });
  }

  const bytes = await pdf.save();
  return Buffer.from(bytes);
}

/** Filename for the attachment, e.g. "Engagement Letter - Acme Ltd.pdf". */
export function engagementPdfFilename(companyName: string): string {
  const safe = sanitize(companyName).replace(/[\\/:*?"<>|]/g, "-").trim() || "Client";
  return `Engagement Letter - ${safe}.pdf`;
}
