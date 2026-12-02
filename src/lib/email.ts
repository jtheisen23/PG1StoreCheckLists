import "server-only";

import type { Transporter } from "nodemailer";

import { prisma } from "./db";
import { open, seal } from "./secret-box";
import { explainSendError, normalizeAppPassword } from "./email-setup";

/**
 * Sending email.
 *
 * Delivery is deliberately dull and defensive. A checklist submission is the
 * record of a store visit; if the mail server is down, refuses the password, or
 * simply is not configured yet, that must never cost someone the audit they
 * just spent forty minutes completing. Nothing in here throws.
 *
 * The account comes from one of two places. Deployment settings (GMAIL_USER and
 * GMAIL_APP_PASSWORD, or SMTP_*) win when present; otherwise the Google account
 * an administrator connected in Admin → Email, whose App Password is stored
 * encrypted (`secret-box.ts`).
 */

export type EmailDriver = "smtp" | "console" | "off";

/** Where the sending account is configured. */
export type EmailSource = "deployment" | "app";

/** A file carried inside the email — a photo the HTML shows as `cid:…`. */
export interface InlineAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
  cid: string;
}

export interface OutgoingEmail {
  to: string[];
  subject: string;
  text: string;
  html: string;
  /**
   * The name shown as the sender — "Thomas Yego via PG1 Checklists". The
   * address stays the connected account's: Gmail only sends as itself.
   */
  fromName?: string;
  /** Where a reply goes: the person who did the walk. */
  replyTo?: string;
  attachments?: InlineAttachment[];
}

export interface SendResult {
  driver: EmailDriver;
  sent: boolean;
  /** Set when nothing was sent, saying why in plain words. */
  reason?: string;
}

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

export interface MailStatus {
  driver: EmailDriver;
  source: EmailSource | null;
  /** The account mail is sent from, when there is one. */
  address: string | null;
  fromName: string | null;
  /**
   * An account was connected in the app but its password can no longer be
   * read — AUTH_SECRET changed since. It needs connecting again.
   */
  unreadable: boolean;
}

const SECRET_PURPOSE = "email-account";

/**
 * Gmail and Google Workspace need an App Password rather than the account
 * password, so the two variables are named for what someone actually pastes.
 * Setting them is the whole configuration; everything else is Google's fixed
 * server details.
 */
export function gmailSmtp(user: string, appPassword: string, from?: string | null): SmtpSettings {
  return {
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    user,
    // Google prints App Passwords in groups of four; the spaces are display
    // only and the server rejects them.
    password: normalizeAppPassword(appPassword),
    from: from?.trim() || user,
  };
}

function deploymentSettings(): SmtpSettings | null {
  const user = process.env.GMAIL_USER?.trim();
  const password = process.env.GMAIL_APP_PASSWORD?.trim();
  if (user && password) return gmailSmtp(user, password, process.env.EMAIL_FROM);

  const host = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPassword = process.env.SMTP_PASSWORD?.trim();
  if (!host || !smtpUser || !smtpPassword) return null;

  const port = Number(process.env.SMTP_PORT ?? 587);
  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    // Port 465 is implicit TLS; 587 upgrades with STARTTLS.
    secure: process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === "true"
      : port === 465,
    user: smtpUser,
    password: smtpPassword,
    from: process.env.EMAIL_FROM?.trim() || smtpUser,
  };
}

function boxKey(): string | null {
  const secret = process.env.AUTH_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

/** Encrypts an App Password for storage. Null when AUTH_SECRET is missing. */
export function sealAppPassword(password: string): string | null {
  const key = boxKey();
  return key ? seal(normalizeAppPassword(password), key, SECRET_PURPOSE) : null;
}

/** The bare address out of `"Name" <a@b.com>`, or the value itself. */
export function addressOf(from: string): string {
  return from.match(/<([^>]+)>/)?.[1]?.trim() ?? from.trim();
}

/** `"PG1 Checklists" <audits@pg1.com>`, with nothing in the name that could break the header. */
export function formatFrom(address: string, name?: string | null): string {
  const clean = name?.replace(/["<>\r\n\\]/g, "").trim();
  return clean ? `"${clean}" <${address}>` : address;
}

async function resolve(orgId: string): Promise<{ status: MailStatus; smtp: SmtpSettings | null }> {
  const configured = process.env.EMAIL_DRIVER?.toLowerCase();
  const deployment = deploymentSettings();

  let account: { address: string; fromName: string | null; secret: string } | null = null;
  if (!deployment) {
    try {
      account = await prisma.emailAccount.findUnique({
        where: { orgId },
        select: { address: true, fromName: true, secret: true },
      });
    } catch (error) {
      console.error("[email] could not read the connected account:", error);
    }
  }
  const key = boxKey();
  const password = account && key ? open(account.secret, key, SECRET_PURPOSE) : null;
  const app = account && password
    ? gmailSmtp(account.address, password, formatFrom(account.address, account.fromName))
    : null;

  const smtp = deployment ?? app;
  const status: MailStatus = {
    driver: "off",
    source: deployment ? "deployment" : account ? "app" : null,
    address: deployment?.user ?? account?.address ?? null,
    fromName: deployment ? null : (account?.fromName ?? null),
    unreadable: Boolean(account && !password),
  };

  if (configured === "off") status.driver = "off";
  else if (configured === "console") status.driver = "console";
  else if (smtp) status.driver = "smtp";
  // In development, showing the mail on the console beats sending nothing and
  // saying nothing.
  else status.driver = process.env.NODE_ENV === "production" ? "off" : "console";

  return { status, smtp };
}

/** Whether, and from where, this organization's mail goes out. */
export async function mailStatus(orgId: string): Promise<MailStatus> {
  return (await resolve(orgId)).status;
}

function transportFor(settings: SmtpSettings): Promise<Transporter> {
  return import("nodemailer").then(({ createTransport }) =>
    createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: { user: settings.user, pass: settings.password },
      // A serverless function should not sit on a mail server that has stopped
      // answering.
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    }),
  );
}

/**
 * Signs in to the mail server without sending anything. Null when it worked,
 * otherwise what went wrong in plain words — used before an account is saved,
 * so a wrong password is caught on the form rather than at the first audit.
 */
export async function verifySmtp(settings: SmtpSettings): Promise<string | null> {
  try {
    const transport = await transportFor(settings);
    await transport.verify();
    transport.close();
    return null;
  } catch (error) {
    return explainSendError(error instanceof Error ? error.message : String(error));
  }
}

export interface Mailer {
  driver: EmailDriver;
  send(message: OutgoingEmail): Promise<SendResult>;
  close(): void;
}

/**
 * One signed-in connection for several messages — the morning reports go out
 * as a batch, and signing in to Gmail once per message is how an account gets
 * "too many login attempts".
 */
export async function openMailer(orgId: string): Promise<Mailer> {
  let resolved: Awaited<ReturnType<typeof resolve>>;
  try {
    resolved = await resolve(orgId);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      driver: "off",
      send: async () => ({ driver: "off", sent: false, reason }),
      close: () => {},
    };
  }
  const { status, smtp } = resolved;
  const driver = status.driver;
  let transport: Transporter | null = null;

  return {
    driver,
    async send(message) {
      const to = message.to.filter(Boolean);
      if (!to.length) return { driver, sent: false, reason: "No recipients." };

      if (driver === "off") {
        return {
          driver,
          sent: false,
          reason: status.unreadable
            ? "The connected account needs connecting again (AUTH_SECRET changed), so nothing was sent."
            : "Email is not connected, so nothing was sent.",
        };
      }

      if (driver === "console") {
        const extras = [
          message.fromName ? `from-name=${message.fromName}` : null,
          message.replyTo ? `reply-to=${message.replyTo}` : null,
          message.attachments?.length ? `inline-photos=${message.attachments.length}` : null,
        ].filter(Boolean);
        console.info(
          `[email:console] to=${to.join(", ")}${extras.length ? ` ${extras.join(" ")}` : ""}\n  subject: ${message.subject}\n${message.text
            .split("\n")
            .map((line) => `  ${line}`)
            .join("\n")}`,
        );
        return { driver, sent: true };
      }

      if (!smtp) return { driver, sent: false, reason: "No mail account is configured." };

      try {
        transport ??= await transportFor(smtp);
        await transport.sendMail({
          from: message.fromName ? formatFrom(addressOf(smtp.from), message.fromName) : smtp.from,
          replyTo: message.replyTo,
          to: to.join(", "),
          subject: message.subject,
          text: message.text,
          html: message.html,
          attachments: message.attachments?.map((file) => ({
            filename: file.filename,
            content: file.content,
            contentType: file.contentType,
            cid: file.cid,
          })),
        });
        return { driver, sent: true };
      } catch (error) {
        // Logged rather than raised: the caller is usually finishing a submission.
        const reason = explainSendError(error instanceof Error ? error.message : String(error));
        console.error(`[email] could not send "${message.subject}": ${reason}`);
        return { driver, sent: false, reason };
      }
    },
    close() {
      transport?.close();
      transport = null;
    },
  };
}

export async function sendEmail(orgId: string, message: OutgoingEmail): Promise<SendResult> {
  const mailer = await openMailer(orgId);
  try {
    return await mailer.send(message);
  } finally {
    mailer.close();
  }
}

/**
 * The public origin, for links inside an email. Vercel supplies its own; a
 * custom domain should be set explicitly so links do not point at a
 * deployment URL that changes with every push.
 */
export function appUrl(): string | null {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  return vercel ? `https://${vercel.replace(/\/+$/, "")}` : null;
}
