"use client";

import { useEffect, useRef, useState } from "react";
import type { Role, ScopeLevel, UserRights } from "@prisma/client";

import { RIGHTS_DESCRIPTIONS, RIGHTS_LABELS, ROLE_LABELS } from "@/lib/role-labels";
import { isAdministrator } from "@/lib/role-access";

/*
 * Role, user rights, and which stores someone sees: the part of a person that
 * decides what they can do. Shared by adding somebody and editing them, so the
 * two forms post the same fields and can never drift apart.
 */

export const accessField =
  "h-10 w-full rounded-lg border bg-[var(--field)] px-2.5 outline-none focus:border-[var(--color-brand-500)]";

export interface DirectoryOptions {
  regions: { id: string; name: string }[];
  districts: { id: string; name: string }[];
  locations: { id: string; name: string; code: string }[];
}

/** Every job title, in seniority order. Any of them is anyone's to give. */
const ROLES = Object.keys(ROLE_LABELS) as Role[];

/** Roles map to the scope level that usually fits them. */
export const DEFAULT_SCOPE: Record<Role, ScopeLevel> = {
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
  rightsOffered,
  initialRole,
  initialRights,
  initialLevel,
  initialPicked = [],
  followRole,
  rightsLocked = false,
  state,
}: {
  directory: DirectoryOptions;
  /**
   * The rights the person filling the form may hand out, decided on the
   * server (`grantableRights`): a Config Admin is not offered Administrator.
   */
  rightsOffered: UserRights[];
  initialRole: Role;
  initialRights: UserRights;
  initialLevel: ScopeLevel;
  initialPicked?: string[];
  /**
   * Adding someone: choosing a role moves "Sees" to what usually fits it.
   * Editing: it does not — promoting a GM to operator keeps their store.
   */
  followRole: boolean;
  /** Shown but not changeable: your own rights. */
  rightsLocked?: boolean;
  /** The form's last result, so the "All" box is re-drawn after a reset. */
  state: { ok?: boolean; error?: string };
}) {
  const [role, setRole] = useState<Role>(initialRole);
  const [rights, setRights] = useState<UserRights>(initialRights);
  const [scopeLevel, setScopeLevel] = useState<ScopeLevel>(initialLevel);
  /** Ids from whichever list the scope level shows. */
  const [picked, setPicked] = useState<string[]>(initialPicked);

  function changeScope(next: ScopeLevel) {
    // Back to where they started gets their own picks back, not an empty list.
    if (next !== scopeLevel) setPicked(next === initialLevel ? initialPicked : []);
    setScopeLevel(next);
  }

  // A new person's form is cleared once they are added — back to the role
  // and rights it opened with, as the form itself is.
  useEffect(() => {
    if (state.ok && followRole) {
      setPicked([]);
      setRole(initialRole);
      setRights(initialRights);
      setScopeLevel(initialLevel);
    }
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

  const elevated = isAdministrator({ rights }) && rights !== initialRights;

  return (
    <>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Role</span>
        <select
          name="role"
          value={role}
          onChange={(event) => {
            const next = event.target.value as Role;
            setRole(next);
            if (followRole) changeScope(DEFAULT_SCOPE[next]);
          }}
          className={accessField}
        >
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {ROLE_LABELS[value]}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">User rights</span>
        <select
          name={rightsLocked ? undefined : "rights"}
          value={rights}
          disabled={rightsLocked}
          onChange={(event) => setRights(event.target.value as UserRights)}
          className={`${accessField} disabled:opacity-60`}
        >
          {(rightsOffered.includes(rights) ? rightsOffered : [rights, ...rightsOffered]).map((value) => (
            <option key={value} value={value}>
              {RIGHTS_LABELS[value]}
            </option>
          ))}
        </select>
        {rightsLocked ? (
          <>
            <input type="hidden" name="rights" value={rights} />
            <span className="text-faint text-[12px]">
              Another administrator has to change your own user rights, so the organization cannot
              lose its last administrator by accident.
            </span>
          </>
        ) : (
          <span
            className={elevated ? "text-[12px]" : "text-faint text-[12px]"}
            style={elevated ? { color: "var(--warn)" } : undefined}
          >
            {elevated ? "◆ " : ""}
            {RIGHTS_DESCRIPTIONS[rights]}
          </span>
        )}
      </label>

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
        {isAdministrator({ rights }) && scopeLevel !== "ORG" ? (
          <span className="text-faint text-[12px]">
            Admin still reaches every store&rsquo;s checklists and schedules. This decides whose walks,
            scores and email they get.
          </span>
        ) : null}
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
  );
}
