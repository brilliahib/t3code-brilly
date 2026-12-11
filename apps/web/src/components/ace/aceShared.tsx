import { RegistryContext } from "@effect/atom-react";
import { awaitAtomResult, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AceRequestError,
  type AceReadOperation,
  type AceWriteOperation,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { AlertCircleIcon, RefreshCwIcon } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { aceEnvironment } from "../../state/ace";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import type { AceGates, AceMember, AceProduct, KanbanStatus } from "./aceModel";

export interface AceProductContextValue {
  readonly environmentId: EnvironmentId;
  readonly workspaceId: string;
  readonly product: AceProduct;
  readonly me: string | null;
  readonly gates: AceGates;
  readonly members: ReadonlyArray<AceMember>;
  readonly columns: ReadonlyArray<KanbanStatus>;
  readonly webUrl: string | null;
  readonly openTask: (taskId: string) => void;
}

const AceProductContext = createContext<AceProductContextValue | null>(null);
export const AceProductProvider = AceProductContext.Provider;
export function useAceProduct(): AceProductContextValue {
  const value = useContext(AceProductContext);
  if (value === null) throw new Error("useAceProduct outside an ACE product");
  return value;
}

export type AceParams = Readonly<Record<string, string>>;

export function useAceRead(
  environmentId: EnvironmentId | null,
  op: AceReadOperation,
  params: AceParams | null,
) {
  return useEnvironmentQuery(
    environmentId !== null && params !== null
      ? aceEnvironment.read({ environmentId, input: { op, params } })
      : null,
  );
}

/** A one-off fresh read for handlers (not render): ace-api's data, or null when it failed. */
export function useAceFetch(environmentId: EnvironmentId) {
  const registry = useContext(RegistryContext);
  return async (op: AceReadOperation, params: AceParams): Promise<unknown> => {
    const exit = await Effect.runPromiseExit(
      awaitAtomResult(registry, aceEnvironment.read({ environmentId, input: { op, params } }), {
        refresh: true,
      }),
    );
    return Exit.isSuccess(exit) ? exit.value : null;
  };
}

const isAceError = Schema.is(AceRequestError);

export type AceWriteResult =
  | { readonly ok: true; readonly data: unknown }
  | {
      readonly ok: false;
      readonly message: string | null;
      readonly incompleteTaskCount: number | null;
    };

/** Sends one ACE mutation; failures come back with ace-api's own message, never thrown. */
export function useAceWrite(environmentId: EnvironmentId) {
  const run = useAtomCommand(aceEnvironment.write, { reportFailure: false });
  return async (
    op: AceWriteOperation,
    params: AceParams,
    body?: unknown,
  ): Promise<AceWriteResult> => {
    const result = await run({
      environmentId,
      input: body === undefined ? { op, params } : { op, params, body },
    });
    if (result._tag === "Success") return { ok: true, data: result.value };
    const error = squashAtomCommandFailure(result);
    return {
      ok: false,
      message: isAceError(error) ? error.detail : error instanceof Error ? error.message : null,
      incompleteTaskCount: isAceError(error) ? (error.incompleteTaskCount ?? null) : null,
    };
  };
}

export const aceToast = {
  success: (title: string) => toastManager.add({ type: "success", title }),
  error: (title: string, description?: string | null) =>
    toastManager.add({
      type: "error",
      title,
      ...(description ? { description } : {}),
    }),
};

/** ace-web's readApiError: ace-api's message when it sent one, else the fallback. */
export const readApiError = (result: AceWriteResult, fallback: string) =>
  result.ok ? fallback : (result.message ?? fallback);

export function statusLabel(gt: ReturnType<typeof useGT>, status: string): string {
  switch (status) {
    case "TODO":
      return gt({ context: "task status" })`To do`;
    case "IN_PROGRESS":
      return gt({ context: "task status" })`In progress`;
    case "IN_REVIEW":
      return gt({ context: "task status" })`In review`;
    case "DONE":
      return gt({ context: "task status" })`Done`;
    case "CANCELLED":
      return gt({ context: "task status" })`Cancelled`;
    default:
      return status;
  }
}

export function priorityLabel(gt: ReturnType<typeof useGT>, priority: string | null): string {
  switch (priority ?? "MEDIUM") {
    case "LOW":
      return gt({ context: "task priority" })`Low`;
    case "HIGH":
      return gt({ context: "task priority" })`High`;
    case "URGENT":
      return gt({ context: "task priority" })`Urgent`;
    case "MEDIUM":
      return gt({ context: "task priority" })`Medium`;
    default:
      return priority ?? "";
  }
}

export function sprintStatusLabel(gt: ReturnType<typeof useGT>, status: string): string {
  switch (status) {
    case "NOT_STARTED":
      return gt({ context: "sprint status" })`Not started`;
    case "STARTED":
      return gt({ context: "sprint status" })`Started`;
    case "FINISHED":
      return gt({ context: "sprint status" })`Finished`;
    default:
      return status;
  }
}

const STATUS_DOT: Record<string, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-info",
  IN_REVIEW: "bg-amber-500",
  DONE: "bg-emerald-500",
};

export function StatusDot({
  status,
  className,
}: {
  readonly status: string;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        STATUS_DOT[status] ?? "bg-muted-foreground/50",
        className,
      )}
    />
  );
}

const PRIORITY_TONE: Record<string, string> = {
  LOW: "text-muted-foreground",
  MEDIUM: "text-foreground/70",
  HIGH: "text-orange-600 dark:text-orange-400",
  URGENT: "text-red-600 dark:text-red-400",
};

export function PriorityText({ priority }: { readonly priority: string | null }) {
  const gt = useGT();
  const value = priority ?? "MEDIUM";
  return (
    <span className={cn("text-2xs font-medium", PRIORITY_TONE[value] ?? "text-muted-foreground")}>
      {priorityLabel(gt, value)}
    </span>
  );
}

export function Initials({
  name,
  avatarUrl,
  className,
}: {
  readonly name: string;
  readonly avatarUrl?: string | null;
  readonly className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return avatarUrl ? (
    <img
      src={avatarUrl}
      alt={name}
      className={cn("size-5 shrink-0 rounded-full object-cover ring-2 ring-background", className)}
    />
  ) : (
    <span
      role="img"
      aria-label={name}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-3xs font-semibold text-muted-foreground ring-2 ring-background",
        className,
      )}
    >
      {initials || "?"}
    </span>
  );
}

export function AvatarStack({
  people,
}: {
  readonly people: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly avatarUrl: string | null;
  }>;
}) {
  if (people.length === 0) return null;
  return (
    <span className="flex -space-x-1.5">
      {people.slice(0, 3).map((person) => (
        <Initials key={person.id} name={person.name} avatarUrl={person.avatarUrl} />
      ))}
      {people.length > 3 ? (
        <span className="pl-2 text-3xs text-muted-foreground">+{people.length - 3}</span>
      ) : null}
    </span>
  );
}

/** Names for user ids, from the product's members; unknown ids show as a short id. */
export function peopleFor(
  ids: ReadonlyArray<string>,
  members: ReadonlyArray<AceMember>,
  fallback: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly avatarUrl: string | null;
  }> = [],
) {
  return ids.map((id) => {
    const member = members.find((candidate) => candidate.userId === id);
    const known = fallback.find((candidate) => candidate.id === id);
    return {
      id,
      name: member?.name ?? known?.name ?? id.slice(0, 6),
      avatarUrl: member?.avatarUrl ?? known?.avatarUrl ?? null,
    };
  });
}

export interface AceOption {
  readonly value: string;
  readonly label: string;
}

export function AceSelect({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  disabled,
}: {
  readonly value: string;
  readonly options: ReadonlyArray<AceOption>;
  readonly onChange: (value: string) => void;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly disabled?: boolean;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <Select
      value={value}
      disabled={disabled ?? false}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label={ariaLabel} className={cn("w-auto min-w-32", className)}>
        <SelectValue>{current?.label ?? value}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function AceLoading({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-6 py-10 text-sm text-muted-foreground">
      <Spinner className="size-4" />
      {children}
    </div>
  );
}

export function AceErrorState({
  error,
  onRetry,
}: {
  readonly error: string;
  readonly onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-6 py-8 text-sm">
      <p className="flex items-center gap-2 text-destructive">
        <AlertCircleIcon className="size-4 shrink-0" />
        {error}
      </p>
      {onRetry ? (
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RefreshCwIcon />
          <T>Retry</T>
        </Button>
      ) : null}
    </div>
  );
}

export function AceEmpty({ children }: { readonly children: ReactNode }) {
  return <p className="px-6 py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

export function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
