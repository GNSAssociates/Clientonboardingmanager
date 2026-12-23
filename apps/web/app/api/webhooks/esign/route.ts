import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { handleEsignWebhook } from "@gns/core";
import { reportError } from "@/lib/observability";

/**
 * POST /api/webhooks/esign — inbound e-sign provider webhook.
 * Dropbox Sign sends event callbacks here. Each one carries event_hash, an
 * HMAC-SHA256 of event_time + event_type made with our API key; anything else is
 * refused, and so is everything while no key is set.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      event?: { event_type?: string; event_time?: string; event_hash?: string };
      signature_request?: {
        signature_request_id?: string;
        signatures?: Array<{ signer_email_address?: string }>;
      };
    };

    const key = process.env.DROPBOX_SIGN_API_KEY;
    if (!key) return NextResponse.json({ error: "not_configured" }, { status: 503 });
    const want = Buffer.from(
      createHmac("sha256", key).update(`${body.event?.event_time ?? ""}${body.event?.event_type ?? ""}`).digest("hex"),
    );
    const given = Buffer.from(String(body.event?.event_hash ?? ""));
    if (want.length !== given.length || !timingSafeEqual(want, given)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const providerRef = body.signature_request?.signature_request_id;
    const eventType = body.event?.event_type;
    const signerEmail = body.signature_request?.signatures?.[0]?.signer_email_address;

    if (!providerRef || !eventType) {
      return NextResponse.json({ error: "missing fields" }, { status: 400 });
    }

    await handleEsignWebhook({
      providerRef,
      eventType,
      signerEmail,
      rawPayload: body as Record<string, unknown>,
    });

    // Dropbox Sign expects a 200 with "Hello API Event Received"
    return new NextResponse("Hello API Event Received", { status: 200 });
  } catch (err) {
    reportError(err, { context: "esign webhook" });
    return new NextResponse("Hello API Event Received", { status: 200 });
  }
}
