declare const Deno: { env: { get(name: string): string | undefined } };

let cachedKey: Promise<CryptoKey> | null = null;

function keyBytes(): Uint8Array {
  const hex = (Deno.env.get("CALENDAR_TOKEN_KEY") || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("CALENDAR_TOKEN_KEY_MISSING");
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function getKey(): Promise<CryptoKey> {
  if (!cachedKey) {
    cachedKey = crypto.subtle.importKey("raw", keyBytes() as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  return cachedKey;
}

function b64encode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64decode(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encryptSecret(plaintext: string | null | undefined): Promise<string | null> {
  if (!plaintext) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await getKey();
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(plaintext)),
  );
  return `v1.${b64encode(iv)}.${b64encode(ciphertext)}`;
}

export async function decryptSecret(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("TOKEN_CIPHERTEXT_INVALID");
  const key = await getKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(parts[1]) as BufferSource },
    key,
    b64decode(parts[2]) as BufferSource,
  );
  return new TextDecoder().decode(plaintext);
}
