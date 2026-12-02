import "server-only";

import { readFile } from "fs/promises";
import path from "path";

import { prisma } from "@/lib/db";
import { LOCAL_UPLOAD_DIR, readPhoto } from "@/lib/storage";
import { formatStoreMoment } from "@/lib/time";
import { snapshotSections, type SnapshotPhoto, type SnapshotSection } from "@/lib/email-content";
import type { InlineAttachment } from "@/lib/email";

/*
 * A submitted walk read back for its email: every section and answer in the
 * order it was walked, with its photos.
 *
 * Photos on Vercel Blob have public URLs and are drawn straight from there,
 * which keeps the email small. Photos held in the database (or on local disk)
 * are behind sign-in, so a mail client could never fetch them; those travel
 * inside the email as inline attachments instead, up to a limit — past it the
 * email says how many more are in the app rather than growing without end.
 */

/** Gmail accepts 25 MB; leave room for the HTML and encoding overhead. */
const INLINE_BYTES_LIMIT = 12 * 1024 * 1024;
const INLINE_PHOTOS_LIMIT = 40;

export interface WalkSnapshot {
  sections: SnapshotSection[];
  attachments: InlineAttachment[];
  photosLeftOut: number;
  /** "December 1, 2026 6:10 PM (EST)", on the store's clock. */
  submittedAt: string | null;
  submitter: { name: string; email: string; active: boolean };
  notes: string | null;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
};

/** The bytes of a photo this app serves itself, or null if they are gone. */
async function ownPhotoBytes(orgId: string, pathname: string): Promise<Buffer | null> {
  const stored = await readPhoto(orgId, pathname);
  if (stored) return stored.bytes;
  // The local-disk driver: same tenant boundary as /api/files.
  const segments = pathname.split("/");
  if (segments[0] !== orgId) return null;
  const root = path.resolve(LOCAL_UPLOAD_DIR);
  const target = path.resolve(root, ...segments);
  if (!target.startsWith(root + path.sep)) return null;
  try {
    return await readFile(target);
  } catch {
    return null;
  }
}

export async function loadWalkSnapshot(orgId: string, submissionId: string): Promise<WalkSnapshot | null> {
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, orgId },
    select: {
      submittedAt: true,
      notes: true,
      user: { select: { name: true, email: true, active: true } },
      location: { select: { timezone: true } },
      responses: {
        select: {
          value: true,
          numericValue: true,
          boolValue: true,
          selected: true,
          passed: true,
          naFlag: true,
          note: true,
          photos: {
            select: { id: true, url: true, pathname: true, mimeType: true },
            orderBy: { createdAt: "asc" },
          },
          item: {
            select: {
              label: true,
              type: true,
              unit: true,
              critical: true,
              position: true,
              section: { select: { title: true, position: true } },
            },
          },
        },
      },
    },
  });
  if (!submission) return null;

  const attachments: InlineAttachment[] = [];
  let inlineBytes = 0;
  let photosLeftOut = 0;

  const rows = [];
  for (const response of submission.responses) {
    const photos: SnapshotPhoto[] = [];
    for (const photo of response.photos) {
      const alt = `Photo for ${response.item.label}`;
      if (/^https?:\/\//i.test(photo.url)) {
        photos.push({ src: photo.url, alt });
        continue;
      }
      if (attachments.length >= INLINE_PHOTOS_LIMIT) {
        photosLeftOut += 1;
        continue;
      }
      const bytes = await ownPhotoBytes(orgId, photo.pathname);
      if (!bytes || inlineBytes + bytes.byteLength > INLINE_BYTES_LIMIT) {
        photosLeftOut += 1;
        continue;
      }
      inlineBytes += bytes.byteLength;
      const cid = `photo-${photo.id}@checklists`;
      attachments.push({
        filename: `photo-${attachments.length + 1}.${EXTENSIONS[photo.mimeType] ?? "jpg"}`,
        content: bytes,
        contentType: photo.mimeType,
        cid,
      });
      photos.push({ src: `cid:${cid}`, alt });
    }

    rows.push({
      sectionTitle: response.item.section.title,
      sectionPosition: response.item.section.position,
      position: response.item.position,
      label: response.item.label,
      type: response.item.type,
      unit: response.item.unit,
      critical: response.item.critical,
      passed: response.passed,
      naFlag: response.naFlag,
      boolValue: response.boolValue,
      numericValue: response.numericValue,
      value: response.value,
      selected: response.selected,
      note: response.note,
      photos,
    });
  }

  return {
    sections: snapshotSections(rows),
    attachments,
    photosLeftOut,
    submittedAt: submission.submittedAt
      ? formatStoreMoment(submission.submittedAt, submission.location.timezone)
      : null,
    submitter: submission.user,
    notes: submission.notes,
  };
}
