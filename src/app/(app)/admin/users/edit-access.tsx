"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { Role, ScopeLevel, UserRights } from "@prisma/client";

import { Button } from "@/components/buttons";
import { LockGlyph } from "@/components/ui";
import { usePreservedForm } from "@/components/preserve-form";
import { AccessFields, type DirectoryOptions } from "@/components/access-fields";
import { updateUserAccess, type FormState } from "@/server/admin-service";

export interface PersonAccess {
  id: string;
  name: string;
  /** What they sign in with, and where their email goes. */
  email: string;
  role: Role;
  rights: UserRights;
  level: ScopeLevel;
  /** Ids at `level` they hold now. */
  picked: string[];
  /** Holds more than one kind — regions and stores, say. */
  mixed: boolean;
}

function Save() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? "Saving…" : "Save changes"}
    </Button>
  );
}

function EditAccessForm({
  person,
  directory,
  rightsOffered,
  isSelf,
  onSaved,
  onCancel,
}: {
  person: PersonAccess;
  directory: DirectoryOptions;
  rightsOffered: UserRights[];
  isSelf: boolean;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [state, action] = useActionState<FormState, FormData>(updateUserAccess, {});
  const form = usePreservedForm(state);

  // Saved: the row above now shows the new role, rights and stores, so the panel closes.
  useEffect(() => {
    if (state.ok) onSaved(state.message ?? "Saved.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form {...form.props} action={action} className="flex flex-col gap-3.5">
      <input type="hidden" name="userId" value={person.id} />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Email</span>
        <input
          name="email"
          type="email"
          required
          defaultValue={person.email}
          autoComplete="off"
          spellCheck={false}
          className="h-10 w-full rounded-lg border bg-[var(--field)] px-2.5 text-[13px] outline-none focus:border-[var(--color-brand-500)]"
        />
        <span className="text-faint text-[12px]">
          What they sign in with, and where their email goes.
        </span>
      </label>
      <AccessFields
        directory={directory}
        rightsOffered={rightsOffered}
        initialRole={person.role}
        initialRights={person.rights}
        initialLevel={person.level}
        initialPicked={person.picked}
        followRole={false}
        rightsLocked={isSelf}
        state={state}
      />

      {person.mixed ? (
        <p className="rounded-lg px-3 py-2 text-[12px]" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
          ◆ {person.name} holds a mix of regions, districts and stores. Saving keeps only what is
          chosen under Sees.
        </p>
      ) : null}
      <p className="text-faint text-[12px]">
        A roster import finds people by email and replaces the stores of everyone it names. If{" "}
        {person.name} is on the roster, make the same change there too, or the next import will put
        their stores back, or add them again under their old address.
      </p>

      {state.error ? (
        <p
          role="alert"
          className="rounded-lg px-3 py-2 text-[12px]"
          style={{ background: "var(--fail-bg)", color: "var(--fail)" }}
        >
          ✕ {state.error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Save />
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * One person on the People list. The details and the existing actions are
 * drawn by the server; this adds "Edit role & access", which opens beneath the
 * row at full width so the store list is usable on a phone. A row the viewer
 * may not change — an Administrator, seen by a Config Admin — says so instead.
 */
export function PersonRow({
  person,
  directory,
  rightsOffered,
  isSelf,
  locked,
  actions,
  children,
}: {
  person: PersonAccess;
  directory: DirectoryOptions;
  /** What the viewer may hand out: `grantableRights` on the server. */
  rightsOffered: UserRights[];
  isSelf: boolean;
  /** Why the viewer may not change this account, when they may not. */
  locked?: string | null;
  actions: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), 8000);
    return () => clearTimeout(timer);
  }, [saved]);

  return (
    <li className="border-b px-4 py-3.5 last:border-b-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {children}
          {saved ? (
            <p role="status" className="mt-1 text-[12px]" style={{ color: "var(--pass)" }}>
              ✓ {saved}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {actions}
          {locked ? (
            <span className="text-faint flex max-w-[12rem] items-start gap-1 text-right text-[12px]" title={locked}>
              <LockGlyph className="mt-px" />
              {locked}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              className="text-[12px] font-medium"
              style={{ color: "var(--info)" }}
            >
              {open ? "Close" : "Edit role & access"}
            </button>
          )}
        </div>
      </div>
      {open && !locked ? (
        <div className="mt-3 rounded-lg border px-4 py-4" style={{ background: "var(--surface)" }}>
          <EditAccessForm
            person={person}
            directory={directory}
            rightsOffered={rightsOffered}
            isSelf={isSelf}
            onSaved={(message) => {
              setOpen(false);
              setSaved(message);
            }}
            onCancel={() => setOpen(false)}
          />
        </div>
      ) : null}
    </li>
  );
}
