"use client";

import { useEffect, useRef, useState } from "react";
import type { Role, ScopeLevel } from "@prisma/client";

import { ROLE_LABELS } from "@/lib/role-labels";
import { isAdministrator } from "@/lib/role-access";

/*
 * Role, and which stores someone sees: the part of a person that decides what
 * they can do. Shared by adding somebody and editing them, so the two forms
 * post the same fields and can never drift apart.
 */

export const accessField =
  "h-10 w-full rounded-lg border bg-[var(--field)] px-2.5 outline-none focus:border-[var(--color-brand-500)]";

export interface DirectoryOptions {
  regions: { id: string; name: string }[];
  districts: { id: string; name: string }[];
  locations: { id: string; name: string; code: string }[];
}

/** Roles map to the scope level that usually fits them. */
export const DEFAULT_SCOPE: Record<Role, ScopeLevel> = {
  ADMIN: "ORG",
  CONFIG_ADMIN: "ORG",
  // A president covers the company. Vice presidents and directors of
  // operations are each given a named set of stores rather than a region,
  // because their patches do not follow the region boundaries.
  PRESIDENT: "ORG",
  VICE_PRESIDENT: "LOCATION",
  DIRECTOR_OF_OPS: "LOCATION",
  REGIONAL: "REGION",
  DISTRICT: "DISTRICT",
  OPERATOR: "LOCATION",
  GM: "LOCATION",
  MANAGER: "LOCATION",
  STAFF: "LOCATION",
};

export function AccessFields({
  directory,
  roles,
  initialRole,
  initialLevel,
  initialPicked = [],
  followRole,
  roleLocked = false,
  state,
}: {
  directory: DirectoryOptions;
  /**
   * The roles the person filling the form may hand out, decided on the server
   * (`grantableRoles`): a Config Admin is not offered Administrator.
   */
  roles: Role[];
  initialRole: Role;
  initialLevel: ScopeLevel;
  initialPicked?: string[];
  /**
   * Adding someone: choosing a role moves "Sees" to what usually fits it.
   * Editing: it does not — promoting a GM to operator keeps their store.
   */
  followRole: boolean;
  /** Shown but not changeable: your own role. */
  roleLocked?: boolean;
  /** The form's last result, so the "All" box is re-drawn after a reset. */
  state: { ok?: boolean; error?: string };
}) {
  const [role, setRole] = useState<Role>(initialRole);
  const [scopeLevel, setScopeLevel] = useState<ScopeLevel>(initialLevel);
  /** Ids from whichever list the scope level shows. */
  const [picked, setPicked] = useState<string[]>(initialPicked);

  function changeScope(next: ScopeLevel) {
    // Back to where they started gets their own picks back, not an empty list.
    if (next !== scopeLevel) setPicked(next === initialLevel ? initialPicked : []);
    setScopeLevel(next);
  }

  // A new person's form is cleared once they are added.
  useEffect(() => {
    if (state.ok && followRole) setPicked([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const choices =
    scopeLevel === "REGION"
      ? directory.regions.map((r) => ({ id: r.id, label: r.name }))
      : scopeLevel === "DISTRICT"
        ? directory.districts.map((d) => ({ id: d.id, label: d.name }))
        : directory.locations.map((l) => ({ id: l.id, label: `#${l.code} ${l.name}` }));
  const noun =
    scopeLevel === "REGION" ? "regions" : scopeLevel === "DISTRICT" ? "districts" : "stores";
  const listed = new Set(choices.map((c) => c.id));
  const allPicked = choices.length > 0 && choices.every((c) => picked.includes(c.id));
  // Held but not offered — a store that has since closed. Not shown, so not
  // submitted by a checkbox; posted below so saving does not quietly drop it.
  const unlisted = picked.filter((id) => !listed.has(id));

  /**
   * React resets the form's boxes once a save settles, and usePreservedForm
   * only restores boxes that are submitted — this one has no name, so after a
   * rejected save it would read unticked over a list that is all ticked. Put
   * it back from state whenever the result or the picks change.
   */
  const allBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const box = allBox.current;
    if (!box) return;
    box.checked = allPicked;
    box.indeterminate = picked.length > 0 && !allPicked;
  }, [state, picked, allPicked]);

  // Either kind of administrator sees every store by holding the role.
  const isAdmin = isAdministrator({ role });
  const roleName = role === "ADMIN" ? "An administrator" : "A config admin";

  return (
    <>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Role</span>
        <select
          name={roleLocked ? undefined : "role"}
          value={role}
          disabled={roleLocked}
          onChange={(event) => {
            const next = event.target.value as Role;
            setRole(next);
            if (followRole) changeScope(DEFAULT_SCOPE[next]);
          }}
          className={`${accessField} disabled:opacity-60`}
        >
          {(roles.includes(role) ? roles : [role, ...roles]).map((value) => (
            <option key={value} value={value}>
              {ROLE_LABELS[value]}
            </option>
          ))}
        </select>
        {roleLocked ? (
          <>
            <input type="hidden" name="role" value={role} />
            <span className="text-faint text-[12px]">
              Another administrator has to change your own role, so the organization cannot lose
              its last administrator by accident.
            </span>
          </>
        ) : isAdmin && initialRole !== role ? (
          <span className="text-[12px]" style={{ color: "var(--warn)" }}>
            {role === "ADMIN"
              ? "◆ An administrator can change checklists, schedules, stores, people and email for the whole company."
              : "◆ A config admin can change checklists, schedules, stores and people for the whole company — everything in Admin except Email."}
          </span>
        ) : null}
      </label>

      {isAdmin ? (
        <>
          <input type="hidden" name="scopeLevel" value="ORG" />
          <p className="text-muted text-[12px]">{roleName} sees every store.</p>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Sees</span>
            <select
              name="scopeLevel"
              value={scopeLevel}
              onChange={(event) => changeScope(event.target.value as ScopeLevel)}
              className={accessField}
            >
              <option value="ORG">Entire organization</option>
              <option value="REGION">Selected regions</option>
              <option value="DISTRICT">Selected districts</option>
              <option value="LOCATION">Selected stores</option>
            </select>
          </label>

          {scopeLevel !== "ORG" ? (
            <div>
              <div className="max-h-48 overflow-y-auto rounded-lg border">
                {/*
                  The same box as the schedule form's store list: the first row,
                  never submitted (no name), part-ticked when some are.
                */}
                {choices.length > 0 ? (
                  <label
                    className="sticky top-0 z-10 flex cursor-pointer items-center gap-2 border-b px-2.5 py-2 text-[12px] font-medium"
                    style={{ background: "var(--surface-sunken)" }}
                  >
                    <input
                      type="checkbox"
                      checked={allPicked}
                      ref={allBox}
                      onChange={() =>
                        setPicked(allPicked ? unlisted : [...unlisted, ...choices.map((c) => c.id)])
                      }
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="flex-1">
                      All {noun} ({choices.length})
                    </span>
                  </label>
                ) : null}
                {choices.map((choice) => (
                  <label
                    key={choice.id}
                    className="flex cursor-pointer items-center gap-2 border-b px-2.5 py-2 text-[12px] last:border-b-0"
                  >
                    <input
                      type="checkbox"
                      name="scopeIds"
                      value={choice.id}
                      checked={picked.includes(choice.id)}
                      onChange={(event) =>
                        setPicked((prev) =>
                          event.target.checked
                            ? [...prev, choice.id]
                            : prev.filter((id) => id !== choice.id),
                        )
                      }
                      className="h-3.5 w-3.5"
                    />
                    {choice.label}
                  </label>
                ))}
                {choices.length === 0 ? (
                  <p className="text-muted px-2.5 py-3 text-[12px]">Nothing to choose yet.</p>
                ) : null}
              </div>
              {unlisted.map((id) => (
                <input key={id} type="hidden" name="scopeIds" value={id} />
              ))}
              {unlisted.length ? (
                <p className="text-faint mt-1.5 text-[12px]">
                  {scopeLevel === "LOCATION"
                    ? `Also keeps ${unlisted.length} closed ${unlisted.length === 1 ? "store" : "stores"} not listed here, so ${unlisted.length === 1 ? "it is" : "they are"} covered again if reopened.`
                    : `Also keeps ${unlisted.length} ${noun} not listed here.`}
                </p>
              ) : null}
              {/*
                Ticking every store is not the same as the whole company: it
                holds the stores there today, and one opened next month is
                nobody's until someone ticks it.
              */}
              {allPicked ? (
                <p className="text-faint mt-1.5 text-[12px]">
                  Only the {noun} there today. To cover ones added later too, choose Entire
                  organization under Sees.
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
