"use client";

import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import type { UserRights } from "@prisma/client";

import { Card, CardHeader } from "@/components/ui";
import { Button } from "@/components/buttons";
import { createUser, type FormState } from "@/server/admin-service";
import { usePreservedForm } from "@/components/preserve-form";
import { AccessFields, accessField as field, type DirectoryOptions } from "@/components/access-fields";

export type { DirectoryOptions };

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" className="w-full" disabled={pending}>
      {pending ? "Adding…" : "Add person"}
    </Button>
  );
}

export function NewUserForm({
  regions,
  districts,
  locations,
  rightsOffered,
  onCreated,
  chrome = "card",
}: DirectoryOptions & {
  /** What the person adding may hand out: `grantableRights` on the server. */
  rightsOffered: UserRights[];
  onCreated?: () => void;
  /** "card" for the admin page; "bare" when embedded in a dialog. */
  chrome?: "card" | "bare";
}) {
  const [state, formAction] = useActionState<FormState, FormData>(createUser, {});
  const preserved = usePreservedForm(state);

  useEffect(() => {
    if (state.ok) {
      preserved.ref.current?.reset();
      onCreated?.();
    }
    // onCreated is a caller callback; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const form = (
    <form
      {...preserved.props}
      action={formAction}
      className={
        chrome === "card"
          ? "flex flex-col gap-3.5 px-5 py-4"
          : "flex flex-col gap-3.5"
      }
    >
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Name</span>
          <input name="name" required placeholder="Alex Rivera" className={field} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Email</span>
          <input
            name="email"
            type="email"
            required
            placeholder="alex@company.com"
            className={field}
          />
        </label>

        <AccessFields
          directory={{ regions, districts, locations }}
          rightsOffered={rightsOffered}
          initialRole="STAFF"
          initialRights="EMPLOYEE"
          initialLevel="LOCATION"
          followRole
          state={state}
        />

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Temporary password</span>
          <input
            name="password"
            type="text"
            required
            minLength={10}
            placeholder="At least 10 characters"
            className={field}
          />
          <span className="text-faint text-[12px]">
            Share it with them directly; they sign in with their email.
          </span>
        </label>

        {state.error ? (
          <p
            role="alert"
            className="rounded-lg px-3 py-2 text-[12px]"
            style={{ background: "var(--fail-bg)", color: "var(--fail)" }}
          >
            {state.error}
          </p>
        ) : null}
        {state.ok ? (
          <p
            className="rounded-lg px-3 py-2 text-[12px]"
            style={{ background: "var(--pass-bg)", color: "var(--pass)" }}
          >
            {state.message}
          </p>
        ) : null}

      <Submit />
    </form>
  );

  if (chrome === "bare") return form;

  return (
    <Card as="section" className="h-fit">
      <CardHeader title="Add a person" />
      {form}
    </Card>
  );
}
