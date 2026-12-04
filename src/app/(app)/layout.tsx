import { requireUser } from "@/lib/auth";
import { roleAndRightsLabel } from "@/lib/role-labels";
import {
  canManageTemplates,
  canSeeDashboard,
  isLeader,
} from "@/lib/permissions";
import {
  getAccessibleLocations,
  getCurrentLocation,
} from "@/lib/current-location";

import { BottomNav, SideNav, type NavItem } from "./nav";
import { LocationSwitcher } from "./location-switcher";
import { UserMenu } from "./user-menu";
import { Brand } from "@/components/brand";
import { SyncStatus } from "@/components/sync-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const locations = await getAccessibleLocations(user);
  const current = await getCurrentLocation(user, locations);

  const items: NavItem[] = [
    { href: "/", label: "Today", icon: "today" },
    { href: "/actions", label: "Actions", icon: "actions" },
    { href: "/submissions", label: "History", icon: "submissions" },
  ];
  // Named rather than a role check spelled out here, so a new role gets a
  // decision in one place instead of quietly missing a menu item.
  if (canSeeDashboard(user)) {
    items.splice(1, 0, { href: "/dashboard", label: "Dashboard", icon: "dashboard" });
  }
  if (isLeader(user)) {
    items.push({ href: "/locations", label: "Locations", icon: "locations" });
    items.push({ href: "/activity", label: "Activity", icon: "activity" });
  }
  if (canManageTemplates(user)) {
    items.push({ href: "/admin", label: "Admin", icon: "admin" });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <ServiceWorkerRegistrar />

      <header
        className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4"
        style={{ background: "var(--surface-raised)" }}
      >
        <Brand
          size={28}
          className="flex min-w-0 flex-1 items-center gap-2"
          nameClassName="hidden truncate text-[14px] font-semibold tracking-tight sm:block"
          logoClassName="max-w-full sm:max-w-[280px]"
        />

        <div className="ml-auto flex items-center gap-3">
          <SyncStatus />
          {current ? (
            <LocationSwitcher locations={locations} currentId={current.id} />
          ) : null}
          <UserMenu name={user.name} roleLabel={roleAndRightsLabel(user)} />
        </div>
      </header>

      <div className="flex flex-1">
        <SideNav items={items} />
        <main className="min-w-0 flex-1 px-4 py-5 pb-24 md:px-6 md:pb-8">
          {children}
        </main>
      </div>

      <BottomNav items={items} />
    </div>
  );
}
