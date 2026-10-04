export type TwilioFormParams = Record<string, string>;

function toBase64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

export async function computeTwilioSignature(authToken: string, url: string, params: TwilioFormParams) {
  const data = url + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return toBase64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data))));
}

function safeEqual(left: string, right: string) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

export async function isValidTwilioSignature(authToken: string, signature: string, url: string, params: TwilioFormParams) {
  if (!authToken || !signature) return false;
  return safeEqual(await computeTwilioSignature(authToken, url, params), signature);
}

export function expectedCallbackUrl(configuredUrl: string, incomingUrl: string) {
  try {
    const configured = new URL(configuredUrl);
    const incoming = new URL(incomingUrl);
    if (configured.protocol !== "https:" || configured.search || configured.hash || incoming.hash) return null;
    const batchId = incoming.searchParams.get("batch_id");
    if (!batchId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)) return null;
    if ([...incoming.searchParams.keys()].length !== 1) return null;
    configured.searchParams.set("batch_id", batchId);
    return configured.toString();
  } catch {
    return null;
  }
}

export function deliveryUpdate(params: TwilioFormParams) {
  const messageSid = params.MessageSid?.trim();
  const status = (params.MessageStatus || params.SmsStatus || "").trim().toLowerCase();
  if (!messageSid || !status || !/^[a-z_]{2,32}$/.test(status)) return null;
  const delivered = status === "delivered" || status === "read" || params.EventType?.toUpperCase() === "READ";
  return { messageSid, status, delivered };
}
