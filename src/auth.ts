// SEC-3: deny by default. Until the owner's password page exists, the only
// way in is a long random owner token sent as a bearer header.

const MIN_TOKEN_LENGTH = 32;

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export async function isOwner(
  authorization: string | null,
  ownerToken: unknown,
): Promise<boolean> {
  if (typeof ownerToken !== "string" || ownerToken.length < MIN_TOKEN_LENGTH) return false;
  if (!authorization || !authorization.startsWith("Bearer ")) return false;
  const [given, wanted] = await Promise.all([
    digest(authorization.slice("Bearer ".length)),
    digest(ownerToken),
  ]);
  let difference = 0;
  for (let i = 0; i < wanted.length; i++) difference |= given[i] ^ wanted[i];
  return difference === 0;
}
