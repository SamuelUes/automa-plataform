// Constant-time string comparison for shared secrets and webhook signatures.
// Direct === / !== comparisons leak timing information that can theoretically
// be used to brute-force secrets byte by byte over many requests.

function bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function timingSafeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const bytesA = bytes(a);
  const bytesB = bytes(b);
  // Compare over the longer length so the loop duration does not reveal the
  // exact length mismatch point; length difference itself is not secret
  // (secrets have a fixed or public format).
  const length = Math.max(bytesA.length, bytesB.length);
  let mismatch = bytesA.length === bytesB.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (bytesA[index % bytesA.length] ?? 0) ^ (bytesB[index % bytesB.length] ?? 0);
  }
  return mismatch === 0;
}
