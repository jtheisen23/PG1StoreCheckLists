import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { runDailyReports } from "@/server/email-reports";

/*
 * Sends the morning reports. Vercel calls this on the schedule in vercel.json
 * and, when CRON_SECRET is set on the project, sends it as a bearer token —
 * which is the only thing standing between this URL and anyone who finds it,
 * so without the secret it refuses to run in production.
 *
 * Running it twice in a day is harmless: each report is keyed on the day and
 * the address, and goes once.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return process.env.NODE_ENV !== "production";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET?.trim() && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "CRON_SECRET is not set, so scheduled reports are switched off. See EMAIL.md." },
      { status: 503 },
    );
  }
  if (!authorized(request)) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  const run = await runDailyReports();
  console.info(`[cron] daily reports: ${JSON.stringify(run)}`);
  return NextResponse.json(run);
}
