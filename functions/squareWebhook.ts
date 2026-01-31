import { json } from "@base44/functions";
import crypto from "crypto";

export const config = {
  auth: false,
};

// MUST match Square Dashboard webhook URL EXACTLY (no trailing slash).
const NOTIFICATION_URL =
  "https://peskoi.base44.app/api/functions/squareWebhook";

function timingSafeEquals(a: string, b: string) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export async function POST(request: Request) {
  try {
    // 1) Read raw body EXACTLY as received (required by Square)
    const rawBody = await request.text();

    // 2) Read Square signature header (HMAC-SHA256)
    const signature = request.headers.get("x-square-hmacsha256-signature");
    if (!signature) {
      return json({ error: "Missing Square signature" }, { status: 401 });
    }

    // 3) Load webhook signature key from secrets
    const secret = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
    if (!secret) {
      return json({ error: "Missing SQUARE_WEBHOOK_SIGNATURE_KEY" }, { status: 500 });
    }

    // 4) Compute expected signature: HMAC_SHA256(secret, NOTIFICATION_URL + rawBody) base64
    const expected = crypto
      .createHmac("sha256", secret)
      .update(NOTIFICATION_URL + rawBody)
      .digest("base64");

    // 5) Compare signatures (timing safe)
    if (!timingSafeEquals(expected, signature)) {
      return json({ error: "Invalid Square signature" }, { status: 401 });
    }

    // 6) Parse event only AFTER verification
    const event = JSON.parse(rawBody);
    console.log("✅ Square webhook verified:", event.type);

    // 7) Respond quickly with 200
    return json({ received: true });
  } catch (err: any) {
    return json({ error: "Webhook error", message: err.message }, { status: 500 });
  }
}