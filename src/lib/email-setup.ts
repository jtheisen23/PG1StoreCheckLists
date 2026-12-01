/**
 * The checks and wording around connecting a mail account. Pure, so the
 * messages someone sees when Google turns them away are tested rather than
 * discovered.
 */

import { isEmail } from "./email-content";

/** Google prints App Passwords as four groups of four; the spaces are display only. */
export function normalizeAppPassword(raw: string): string {
  return raw.replace(/\s+/g, "");
}

/** Null when it looks like an App Password, otherwise what is wrong in plain words. */
export function appPasswordProblem(raw: string): string | null {
  const value = normalizeAppPassword(raw);
  if (!value) return "Paste the App Password Google gave you.";
  if (value.length !== 16) {
    return (
      `That is ${value.length} characters; a Google App Password is 16. ` +
      "It is not the account's normal password — create one at myaccount.google.com/apppasswords."
    );
  }
  return null;
}

export function senderAddressProblem(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter the Gmail or Google Workspace address to send from.";
  if (!isEmail(value)) return `"${value}" is not a complete email address.`;
  return null;
}

/**
 * What a failed sign-in or send means, for the person looking at the form.
 * Google's own replies are SMTP codes with a paragraph of text; the code is
 * what decides the advice, and the original is kept on the end for anyone
 * who needs it.
 */
export function explainSendError(raw: string): string {
  const message = raw.trim();
  const has = (needle: string) => message.toLowerCase().includes(needle.toLowerCase());

  if (has("5.7.9") || has("application-specific password required")) {
    return (
      "Google wants an App Password, not the account's normal password. " +
      "Turn on 2-Step Verification, then create one at myaccount.google.com/apppasswords."
    );
  }
  if (has("5.7.8") || has("username and password not accepted") || has("invalid login")) {
    return (
      "Google did not accept that address and App Password. Check the address is " +
      "the account the App Password was created on, and that the password was " +
      "copied in full. If your company's Google admin has turned App Passwords " +
      "off, they will need to allow them for this account."
    );
  }
  if (has("5.4.5") || has("daily user sending limit") || has("sending limit exceeded")) {
    return "This account has hit Google's daily sending limit. Sending resumes within 24 hours.";
  }
  if (has("5.7.0") && has("too many login attempts")) {
    return "Google has paused sign-ins for this account after too many attempts. Wait a few minutes and try again.";
  }
  if (has("ETIMEDOUT") || has("ECONNREFUSED") || has("ENOTFOUND") || has("timeout")) {
    return `Could not reach the mail server (${message}). Try again in a minute.`;
  }
  return message || "The mail server refused the message without saying why.";
}
