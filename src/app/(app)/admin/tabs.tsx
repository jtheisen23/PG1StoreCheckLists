"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { LockGlyph } from "@/components/ui";

const TABS = [
  { href: "/admin/locations", label: "Stores" },
  { href: "/admin/templates", label: "Checklists" },
  { href: "/admin/schedules", label: "Schedules" },
  { href: "/admin/close-rating", label: "Close rating" },
  { href: "/admin/sub-specs", label: "Sub specs" },
  { href: "/admin/users", label: "People" },
  { href: "/admin/email", label: "Email" },
  { href: "/admin/branding", label: "Branding" },
];

/**
 * A tab this person may look at but not change carries a padlock — Branding,
 * for a Config Admin. It leads to a page that says it is locked and who can
 * change it, rather than a gap in the row they might take for a missing
 * feature.
 */
export function AdminTabs({ locked: lockedTabs }: { locked: string[] }) {
  const pathname = usePathname();
  return (
    // The tabs are wider than a phone: the row scrolls rather than pushing the
    // page sideways.
    <div className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto border-b px-4 pb-3 md:mx-0 md:px-0">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        const locked = lockedTabs.includes(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-label={locked ? `${tab.label} (locked)` : undefined}
            className="flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap"
            style={
              active
                ? { background: "var(--info-bg)", color: "var(--info)" }
                : { color: "var(--text-muted)" }
            }
          >
            {locked ? <LockGlyph /> : null}
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
