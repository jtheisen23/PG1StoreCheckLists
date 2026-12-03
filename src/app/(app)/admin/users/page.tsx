import type { Metadata } from "next";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, grantableRoles, personChangeProblem } from "@/lib/permissions";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { relativeTime } from "@/lib/time";
import { toggleUserActive } from "@/server/admin-service";
import { ResetPassword } from "./reset-password";
import { PersonRow, type PersonAccess } from "./edit-access";
import { RosterPanel } from "./roster-panel";
import { knownEmailDomains } from "@/server/email-domains";
import { NewUserForm } from "@/components/new-user-form";
import { getDirectoryOptions } from "@/server/directory";
import { DEFAULT_SCOPE } from "@/components/access-fields";
import type { Role, ScopeLevel } from "@prisma/client";

export const metadata: Metadata = { title: "People" };
export const dynamic = "force-dynamic";
// A roster import creates dozens of accounts, and each password is hashed
// slowly on purpose.
export const maxDuration = 60;

export default async function UsersPage() {
  const user = await requireUser();

  const [people, directory, stores] = await Promise.all([
    prisma.user.findMany({
      where: { orgId: user.orgId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        lastLoginAt: true,
        scopes: {
          select: {
            level: true,
            regionId: true,
            districtId: true,
            locationId: true,
            region: { select: { name: true } },
            district: { select: { name: true } },
            location: { select: { name: true, code: true } },
          },
        },
      },
    }),
    getDirectoryOptions(user.orgId),
    prisma.location.findMany({
      where: { orgId: user.orgId },
      select: { code: true, name: true, active: true },
      orderBy: { code: "asc" },
    }),
  ]);

  const knownDomains = await knownEmailDomains(user.orgId);
  const roles = grantableRoles(user, Object.keys(ROLE_LABELS) as Role[]);

  return (
    <>
      <PageHeader
        title="People"
        description={`${people.filter((p) => p.active).length} active of ${people.length}. Scope decides which stores someone sees.`}
      />

      <RosterPanel
        knownDomains={knownDomains}
        people={people.map((p) => ({
          email: p.email,
          name: p.name,
          role: p.role,
          active: p.active,
          wholeOrg: p.scopes.some((scope) => scope.level === "ORG"),
        }))}
        stores={stores}
        actorEmail={user.email}
      />


      <div className="grid gap-4 lg:grid-cols-[1fr_23rem]">
        <div>
          {people.length === 0 ? (
            <Card>
              <EmptyState title="No people yet" />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <ul>
                {people.map((person) => {
                  // A Config Admin sees an Administrator's row but cannot
                  // change it: no role, stores, password or deactivating.
                  const locked = personChangeProblem(user, person);
                  return (
                    <PersonRow
                      key={person.id}
                      person={accessOf(person)}
                      directory={directory}
                      roles={roles}
                      isSelf={person.id === user.id}
                      locked={locked}
                      actions={
                        /*
                          Setting a password is offered on your own row too. An
                          administrator who set the organization up was signed in by
                          that act and may never have typed their password — which
                          is exactly when they cannot sign in anywhere else.
                          Deactivating yourself stays off the table.
                        */
                        locked ? null : (
                          <>
                            {person.id === user.id ? (
                              <span className="text-faint text-[12px]">You</span>
                            ) : null}
                            <ResetPassword
                              userId={person.id}
                              name={person.id === user.id ? "yourself" : person.name}
                            />
                            {person.id === user.id ? null : (
                              <form action={toggleUserActive}>
                                <input type="hidden" name="userId" value={person.id} />
                                <button
                                  type="submit"
                                  className="text-[12px] font-medium"
                                  style={{
                                    color: person.active ? "var(--fail)" : "var(--info)",
                                  }}
                                >
                                  {person.active ? "Deactivate" : "Reactivate"}
                                </button>
                              </form>
                            )}
                          </>
                        )
                      }
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[14px] font-medium">{person.name}</p>
                        <Badge tone={person.active ? "neutral" : "fail"}>
                          {person.active ? ROLE_LABELS[person.role] : "Deactivated"}
                        </Badge>
                      </div>
                      <p className="text-muted mt-0.5 text-[12px]">
                        {person.email}
                        {person.lastLoginAt
                          ? ` · last signed in ${relativeTime(person.lastLoginAt)}`
                          : " · never signed in"}
                      </p>
                      <p className="text-faint mt-1 text-[12px]">
                        {describeScopes(person.scopes)}
                      </p>
                    </PersonRow>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <NewUserForm {...directory} roles={roles} />
      </div>
    </>
  );
}

/**
 * What the editor opens with. A person holding one kind of thing (stores, say)
 * opens on that list with them ticked; somebody holding nothing opens on what
 * their role usually gets.
 */
function accessOf(person: {
  id: string;
  name: string;
  role: Role;
  scopes: { level: ScopeLevel; regionId: string | null; districtId: string | null; locationId: string | null }[];
}): PersonAccess {
  const levels = [...new Set(person.scopes.map((s) => s.level))];
  const level: ScopeLevel = levels.includes("ORG")
    ? "ORG"
    : (levels[0] ?? DEFAULT_SCOPE[person.role]);
  const picked = person.scopes
    .filter((s) => s.level === level)
    .map((s) => s.regionId ?? s.districtId ?? s.locationId)
    .filter((id): id is string => Boolean(id));
  return {
    id: person.id,
    name: person.name,
    role: person.role,
    level,
    picked,
    mixed: !levels.includes("ORG") && levels.length > 1,
  };
}

type ScopeRow = {
  level: string;
  region: { name: string } | null;
  district: { name: string } | null;
  location: { name: string; code: string } | null;
};

function describeScopes(scopes: ScopeRow[]): string {
  if (!scopes.length) return "No stores assigned";
  if (scopes.some((s) => s.level === "ORG")) return "Entire organization";

  const names = scopes.map(
    (s) =>
      s.region?.name ??
      s.district?.name ??
      (s.location ? `#${s.location.code} ${s.location.name}` : "—"),
  );
  return names.length > 4
    ? `${names.slice(0, 4).join(", ")} +${names.length - 4} more`
    : names.join(", ");
}
