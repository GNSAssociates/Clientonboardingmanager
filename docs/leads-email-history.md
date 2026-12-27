# Leads: email history and draft replies

Opening a lead shows everything between GNS and that person:

- **Emails** to or from the lead's email address, found in **info@ and every staff mailbox** (any folder: Inbox, Sent Items, archive). Both directions, with attachment names; anything that looks like a quote or engagement letter is tagged **QUOTE**.
- **Emails the platform sent itself** (from the email log).
- **Calls, WhatsApp, meetings and texts**, logged with **Log a call, WhatsApp or meeting**.
- **Every change**: stage, owner, follow-up date, notes, firm, intake started, drafts saved.

A **New** lead moves to **Contacted** by itself once a GNS reply is found, or when an outgoing call or WhatsApp is logged.

**Draft reply** checks an Instant Fee Quote against today's website prices (`apps/web/lib/quote-rules.ts`), shows staff any line that has changed, and writes a reply using today's figures. **Save to Outlook drafts** puts it in the Drafts folder of whoever pressed it. It is never sent from the platform.

## How inquiries are kept apart from day-to-day mail

Leads come from the website form, Calendly bookings, emails to info@ that read like an enquiry (see "Leads that arrive by themselves") and **Add lead**. Email history then searches for **that lead's exact address**, so HMRC, Companies House, suppliers and clients never appear on a lead.

The email a lead was made from always shows, even if it has since been moved to Junk Email or Deleted Items (Microsoft's search leaves those out).

## One-off setup: Microsoft 365 permissions (admin)

The platform already uses an Entra app registration to send mail (Mail.Send). Two more **application** permissions are needed:

| Permission | Used for |
|---|---|
| `Mail.Read` | Email history on a lead |
| `Mail.ReadWrite` | Saving draft replies to Outlook Drafts |

1. Entra admin centre → **App registrations** → the platform's app (same client id as `ENTRA_CLIENT_ID`) → **API permissions** → **Add a permission** → Microsoft Graph → **Application permissions** → tick `Mail.Read` and `Mail.ReadWrite` → **Grant admin consent**.
2. **Restrict it to GNS staff mailboxes.** Without this, the two permissions cover every mailbox in the tenant. In Exchange Online PowerShell, with a mail-enabled security group containing info@ and the staff mailboxes:
   ```powershell
   New-ApplicationAccessPolicy -AppId <ENTRA_CLIENT_ID> -PolicyScopeGroupId gns-platform-mailboxes@gnsassociates.co.uk -AccessRight RestrictAccess -Description "GNS platform: staff mailboxes only"
   Test-ApplicationAccessPolicy -AppId <ENTRA_CLIENT_ID> -Identity info@gnsassociates.co.uk
   ```
   This also restricts `Mail.Send`, so include every mailbox the platform sends from.

Until this is done, the lead timeline shows calls, WhatsApp and changes, with a note that emails are not available yet, and Draft reply offers **Copy text** and **Open in mail app** instead of saving to Outlook.

## Settings (optional)

| Variable | Default | Meaning |
|---|---|---|
| `LEADS_MAIL_DOMAINS` | `gnsassociates.co.uk,gnsuk.com` | Our own domains: mail from these is "sent by GNS". Staff accounts on these domains are searched. |
| `LEADS_MAILBOXES` | (none) | Extra shared mailboxes to search, comma-separated, e.g. `quotes@gnsassociates.co.uk`. info@ (`MAIL_FROM_EMAIL`) is always searched. |

## Keeping prices in step with the website

`quote-rules.ts` mirrors the calculator on `/instant-fee-quote/` (the "Instant Quote" snippet plus Custom CSS & JS #20452). When the website's prices change, update the price points there; otherwise every quote will show as "differs from today's prices". Tests: `npx tsx apps/web/scripts/test-quote-rules.mts`.

## Leads that arrive by themselves

Uses the same Mail.Read permission; without it the Leads page shows a note naming the Microsoft app that needs it.

- **Calendly**: booking emails are read from `LEADS_CALENDLY_MAILBOXES` (default lg@gnsassociates.co.uk) and info@. A booking
  becomes a lead at the Meeting stage with the meeting date as its follow-up. A cancellation is noted and moves it back to
  Contacted, to follow up today. Nothing needs installing in WordPress or Calendly.
- **Website forms**: read from the emails the website sends to info@ (from `LEADS_WEBSITE_SENDERS`, default info@gnsuk.com), so
  nothing needs setting up in WordPress. The Contact Form, "New email from" and tax return request layouts are known; any other
  website email with somebody's address in it comes in marked CHECK. Junk Email is included, Deleted Items is not. Our own tests
  (sent with a GNS address), newsletter and feedback forms are left out. **Limit:** a form that never emails info@ cannot be seen
  this way. The GNS Leads Bridge plugin (needs the leads secret) sends every form directly; using both makes no duplicates.
- **info@**: a new email that asks about accountancy work becomes a New lead. Unclear ones are marked CHECK, with
  "Yes, a lead" and "Not a lead" buttons. Existing clients, HMRC, automatic mail, sellers, job hunters and GNS staff are ignored.
  Junk Email is looked at too, for enquiries and Calendly bookings; an enquiry found there is always marked CHECK.
  Deleted Items is not looked at. One moved back to the inbox within a day of arriving is still picked up.
  The rules are in `apps/web/lib/lead-scan-rules.ts`.
- The first look goes back 60 days. After that it looks when somebody opens the Leads page, at most every five minutes. To look
  when nobody has it open, the server needs a scheduled job every 10 minutes:
  `curl -s -H "Authorization: Bearer $CRON_SECRET" https://practiceagents.co.uk/api/leads/scan/cron`

If access is limited to certain mailboxes (above), lg@ and info@ must be among them.

## Who can see leads

Leads → **Who can see leads** (administrators only): every lead, only leads given to them, or no leads. Administrators always
see every lead. Everyone else starts at "only leads given to them". Seeing a lead includes its emails with every GNS mailbox,
except on a lead that a limited person typed in themselves: there they see only what info@ and their own mailbox hold.

Clicking an email opens it in Outlook on the web. Outlook only opens a mailbox the reader has access to, so their own copy is
used first; "read here" shows the text to anyone who can see the lead.
