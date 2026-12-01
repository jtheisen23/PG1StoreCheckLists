/**
 * Preflight for a deployment. Runs before the build so a misconfigured
 * environment fails loudly here, instead of shipping a site that 500s on the
 * first request with the reason buried in a log.
 *
 * Every message says what to fix and where to find the value.
 */
import { directDatabaseUrl, isPooled } from "./direct-url.mjs";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const problems = [];
const warnings = [];

// --- DATABASE_URL ---------------------------------------------------------

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  problems.push(
    "DATABASE_URL is not set.\n" +
      "    Neon → your project → Connection string, with 'Connection pooling' ON.\n" +
      "    Set DIRECT_DATABASE_URL at the same time: the same panel with\n" +
      "    'Connection pooling' OFF. Migrations cannot run through a pooler,\n" +
      "    so you will need both.",
  );
} else {
  let parsed;
  try {
    parsed = new URL(dbUrl);
  } catch {
    problems.push(`DATABASE_URL could not be parsed. ${diagnose(dbUrl)}`);
  }

  if (parsed && !/^postgres(ql)?:$/.test(parsed.protocol)) {
    problems.push(
      `DATABASE_URL should start with postgresql:// (found "${parsed.protocol}//").`,
    );
  }

  if (parsed && isRemote(parsed.hostname) && !parsed.searchParams.has("sslmode")) {
    warnings.push(
      "DATABASE_URL has no sslmode. Hosted databases normally need " +
        "?sslmode=require on the end.",
    );
  }

  // Neon's pooled endpoint is PgBouncer in transaction mode, where Prisma's
  // prepared statements break: queries fail intermittently at runtime with
  // 'prepared statement "s0" already exists'. The build succeeds, so this only
  // shows up once real people are using the app.
  if (parsed && /-pooler\./.test(parsed.hostname) &&
      parsed.searchParams.get("pgbouncer") !== "true") {
    warnings.push(
      "DATABASE_URL is a pooled endpoint without ?pgbouncer=true.\n" +
        "    Prisma needs that flag through a transaction-mode pooler, or\n" +
        "    queries fail intermittently once the app is under real use.\n" +
        "    Append &pgbouncer=true to DATABASE_URL (leave DIRECT_DATABASE_URL alone).",
    );
  }
}

// --- DIRECT_DATABASE_URL --------------------------------------------------

// DIRECT_DATABASE_URL, or the DATABASE_URL_UNPOOLED that Neon's Vercel
// integration sets beside a pooled DATABASE_URL on each preview deployment.
const direct = directDatabaseUrl();
const directUrl = direct?.url;
const directName = direct?.from ?? "DIRECT_DATABASE_URL";
const pooled = isPooled;

if (directUrl) {
  if (pooled(directUrl)) {
    problems.push(
      `${directName} points at the POOLED endpoint (it contains '-pooler').\n` +
        "    Migrations cannot run through a connection pooler.\n" +
        "    The direct string is the same one with '-pooler' removed from the\n" +
        "    host, e.g.\n" +
        "      pooled  ep-name-123-pooler.c-2.us-east-2.aws.neon.tech\n" +
        "      direct  ep-name-123.c-2.us-east-2.aws.neon.tech\n" +
        "    In Neon it is the same panel with 'Connection pooling' OFF.",
    );
  }
  // Only worth saying when neither is pooled. If DATABASE_URL is pooled the
  // error above already covers it, and "that is fine" would contradict it.
  if (directUrl === dbUrl && !pooled(dbUrl)) {
    warnings.push(
      `${directName} is identical to DATABASE_URL, so it is doing nothing. ` +
        "That is fine for a database with no pooler in front of it.",
    );
  }
} else if (pooled(dbUrl)) {
  problems.push(
    "DATABASE_URL is a pooled endpoint but DIRECT_DATABASE_URL is not set.\n" +
      "    Migrations cannot run through a connection pooler. Add the unpooled\n" +
      "    string as DIRECT_DATABASE_URL (Neon: 'Connection pooling' OFF).\n" +
      "    Neon's Vercel integration provides it as DATABASE_URL_UNPOOLED, which\n" +
      "    is used when present.",
  );
}

// --- AUTH_SECRET ----------------------------------------------------------

const secret = process.env.AUTH_SECRET;
if (!secret) {
  problems.push(
    "AUTH_SECRET is not set. Generate one with:  openssl rand -base64 32",
  );
} else if (secret.length < 32) {
  problems.push(
    `AUTH_SECRET is ${secret.length} characters; it must be at least 32.\n` +
      "    Generate one with:  openssl rand -base64 32",
  );
} else if (/^(dev|test|change|secret|password)/i.test(secret)) {
  warnings.push(
    "AUTH_SECRET looks like a placeholder. Signing keys must be random — " +
      "anyone who guesses it can forge a session.",
  );
}

// --- photo storage --------------------------------------------------------

const driver = process.env.PHOTO_STORAGE?.toLowerCase();
if (driver && !["database", "blob", "local"].includes(driver)) {
  problems.push(
    `PHOTO_STORAGE is "${driver}"; it must be database, blob or local.`,
  );
}
if (driver === "blob" && !process.env.BLOB_READ_WRITE_TOKEN) {
  problems.push("PHOTO_STORAGE is 'blob' but BLOB_READ_WRITE_TOKEN is not set.");
}
if (driver === "local" && process.env.VERCEL) {
  warnings.push(
    "PHOTO_STORAGE is 'local' on Vercel. Local disk does not survive a " +
      "deployment — photos will disappear. Use 'database' or 'blob'.",
  );
}

/**
 * Says what is actually wrong with an unparseable connection string.
 *
 * "Not valid" on its own sends people hunting through a value they cannot see.
 * These are the ways it goes wrong in practice — nearly always a paste that
 * carried something extra. The value itself is never echoed: it holds the
 * database password, and build logs are not private.
 */
function diagnose(value) {
  const quoted = /^["'].*["']$/s.test(value);
  const padded = value !== value.trim();
  const multiline = /[\r\n]/.test(value);
  const trimmed = value.trim().replace(/^["']|["']$/g, "");

  const causes = [];
  // Neon's connect panel offers several formats. Two of them are not bare
  // URLs, and both look right at a glance in a settings field.
  if (/^\s*psql\s/i.test(value)) {
    causes.push(
      "It is the psql command form (`psql 'postgresql://…'`). Switch Neon's " +
        "snippet selector to the plain connection string.",
    );
  } else if (/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(value)) {
    causes.push(
      "It looks like a whole .env line (`DATABASE_URL=postgresql://…`). Paste " +
        "only the value, from postgresql:// onwards.",
    );
  }
  if (quoted) {
    causes.push(
      "It is wrapped in quotes. Vercel stores the field exactly as typed, so " +
        "paste the string on its own — no surrounding \" or '.",
    );
  }
  if (multiline) {
    causes.push("It contains a line break — the paste picked up a newline.");
  }
  if (padded && !quoted && !multiline) {
    causes.push("It has leading or trailing whitespace.");
  }
  if (!causes.length && !/^postgres(ql)?:\/\//.test(trimmed)) {
    causes.push(
      "It does not start with postgresql:// — check you copied the whole " +
        "connection string and not just part of it.",
    );
  }
  if (!causes.length) {
    causes.push("Re-copy it from Neon rather than editing it by hand.");
  }

  // Enough to recognise the value without revealing the password.
  const shape = `${trimmed.slice(0, 13)}… (${value.length} characters)`;
  return `${causes.join(" ")}\n    Received: ${shape}`;
}

function isRemote(hostname) {
  return !["localhost", "127.0.0.1", "::1", "db", "postgres"].includes(hostname);
}

// --- email ----------------------------------------------------------------
//
// Optional. Email is a feature you switch on, not a thing the app needs to run,
// so a half-finished setup is a warning rather than a failed build — but a
// half-finished setup silently sends nothing, which is worth saying out loud.

const gmailUser = process.env.GMAIL_USER?.trim();
const gmailPassword = process.env.GMAIL_APP_PASSWORD?.trim();
const smtpHost = process.env.SMTP_HOST?.trim();

if (gmailUser || gmailPassword) {
  if (!gmailUser || !gmailPassword) {
    warnings.push(
      `Email is half configured: ${gmailUser ? "GMAIL_APP_PASSWORD" : "GMAIL_USER"} is missing, ` +
        "so no audit emails will be sent. Both are needed.",
    );
  } else if (!gmailUser.includes("@")) {
    warnings.push(`GMAIL_USER should be a full address; got "${gmailUser}".`);
  } else if (gmailPassword.replace(/\s+/g, "").length !== 16) {
    // Google issues App Passwords as 16 characters, shown in groups of four.
    warnings.push(
      "GMAIL_APP_PASSWORD does not look like a Google App Password (16 " +
        "characters). An ordinary account password will be rejected — see EMAIL.md.",
    );
  }
} else if (smtpHost) {
  if (!process.env.SMTP_USER?.trim() || !process.env.SMTP_PASSWORD?.trim()) {
    warnings.push(
      "SMTP_HOST is set but SMTP_USER or SMTP_PASSWORD is missing, so no " +
        "audit emails will be sent.",
    );
  }
}

if ((gmailUser && gmailPassword) || smtpHost) {
  if (!process.env.APP_URL?.trim() && !process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()) {
    warnings.push(
      "APP_URL is not set, so audit emails will go out without a link back " +
        "to the submission.",
    );
  }
}

// The morning report is sent by Vercel Cron (vercel.json), which proves itself
// with CRON_SECRET. Without it the endpoint refuses to run, so a deployment on
// Vercel without one has rules that look on and a report that never arrives.
if (process.env.VERCEL && !process.env.CRON_SECRET?.trim()) {
  warnings.push(
    "CRON_SECRET is not set, so the daily email report cannot run. Add one in " +
      "Vercel → Settings → Environment Variables (any long random string, e.g. " +
      "openssl rand -base64 32) — see EMAIL.md.",
  );
}

// --- report ---------------------------------------------------------------

for (const warning of warnings) console.warn(`[env] warning: ${warning}`);

if (problems.length) {
  console.error(
    `\n[env] ${problems.length} problem(s) stopped the build:\n\n` +
      problems.map((p) => `  ✗ ${p}`).join("\n\n") +
      "\n\nOn Vercel these live in Settings → Environment Variables." +
      "\nLocally they live in .env — see .env.example.\n",
  );
  process.exit(1);
}

console.log(
  `[env] Configuration looks good${warnings.length ? ` (${warnings.length} warning(s) above)` : ""}.`,
);
