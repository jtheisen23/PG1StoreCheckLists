import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/**
 * Encrypts a credential the app has to keep — the Gmail App Password entered
 * in Admin → Email — so a copy of the database alone does not hand anyone the
 * company's mail account.
 *
 * AES-256-GCM, with the key derived from AUTH_SECRET and a purpose string, so
 * the same secret cannot decrypt something sealed for another use. Rotating
 * AUTH_SECRET makes what was sealed unreadable; `open` then returns null and
 * the page asks for the password again rather than throwing.
 *
 * Pure apart from `randomBytes`: the secret is passed in, so this is tested
 * without a server or an environment.
 */

const VERSION = "v1";

function keyFor(secret: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "pg1-secret-box", purpose, 32));
}

export function seal(plain: string, secret: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, body]).toString("base64")}`;
}

/** The sealed value, or null if it was tampered with or sealed under another key. */
export function open(sealed: string, secret: string, purpose: string): string | null {
  const [version, payload] = sealed.split(":", 2);
  if (version !== VERSION || !payload) return null;
  try {
    const raw = Buffer.from(payload, "base64");
    if (raw.length < 28) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const body = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", keyFor(secret, purpose), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
