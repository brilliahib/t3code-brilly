import { T, useGT } from "gt-react";
import { RefreshCwIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { Textarea } from "../ui/textarea";
import {
  canCancelRequest,
  canReviewRequest,
  readTaskRequests,
  requestRef,
  type AceTaskRequest,
} from "./aceModel";
import {
  aceToast,
  AceEmpty,
  AceErrorState,
  AceLoading,
  AceSelect,
  formatDate,
  formatDateTime,
  peopleFor,
  priorityLabel,
  readApiError,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

const REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;

function requestStatusLabel(gt: ReturnType<typeof useGT>, status: string) {
  switch (status) {
    case "PENDING":
      return gt({ context: "task request status" })`Pending`;
    case "APPROVED":
      return gt({ context: "task request status" })`Approved`;
    case "REJECTED":
      return gt({ context: "task request status" })`Rejected`;
    case "CANCELLED":
      return gt({ context: "task request status" })`Cancelled`;
    default:
      return status;
  }
}

const STATUS_VARIANT = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "error",
  CANCELLED: "outline",
} as const;

function RequestStatusBadge({ status }: { readonly status: string }) {
  const gt = useGT();
  const variant =
    status in STATUS_VARIANT ? STATUS_VARIANT[status as keyof typeof STATUS_VARIANT] : "outline";
  return (
    <Badge size="sm" variant={variant}>
      {requestStatusLabel(gt, status)}
    </Badge>
  );
}

export function AceRequestsTab() {
  const gt = useGT();
  const { environmentId, product, members, me } = useAceProduct();
  const query = useAceRead(environmentId, "requests", { productId: product.id });
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const requests = readTaskRequests(query.data);
  const visible = requests.filter(
    (request) => (!status || request.status === status) && (!mine || request.requesterId === me),
  );
  const open = requests.find((request) => request.id === openId) ?? null;
  const nameOf = (id: string | null) => (id ? (peopleFor([id], members)[0]?.name ?? id) : "-");

  if (query.data === null)
    return query.error ? (
      <AceErrorState error={query.error} onRetry={query.refresh} />
    ) : (
      <AceLoading>
        <T>Loading requests…</T>
      </AceLoading>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <h3 className="text-sm font-medium">
          <T>Task requests</T>
        </h3>
        <AceSelect
          ariaLabel={gt`Status`}
          value={status}
          options={[
            { value: "", label: gt`All statuses` },
            ...REQUEST_STATUSES.map((value) => ({ value, label: requestStatusLabel(gt, value) })),
          ]}
          onChange={setStatus}
        />
        <label className="flex items-center gap-2 text-xs">
          <Checkbox checked={mine} onCheckedChange={(checked) => setMine(checked === true)} />
          <T>My requests</T>
        </label>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          className="ml-auto"
          aria-label={gt`Refresh requests`}
          onClick={query.refresh}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      {visible.length === 0 ? (
        <AceEmpty>
          <T>No task requests.</T>
        </AceEmpty>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-medium">
                  <T>Title</T>
                </th>
                <th className="px-2 py-2 font-medium">
                  <T>Requestor</T>
                </th>
                <th className="px-2 py-2 font-medium">
                  <T>Status</T>
                </th>
                <th className="px-2 py-2 font-medium">
                  <T>Priority</T>
                </th>
                <th className="px-2 py-2 font-medium">
                  <T>Story points</T>
                </th>
                <th className="px-2 py-2 font-medium">
                  <T>Submitted</T>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((request) => (
                <tr
                  key={request.id}
                  className={cn(
                    "cursor-pointer border-b hover:bg-accent/40",
                    request.id === openId && "bg-accent/60",
                  )}
                  onClick={() => setOpenId(request.id)}
                >
                  <td className="px-4 py-2">
                    <span className="mr-2 font-mono text-2xs text-muted-foreground">
                      {requestRef(product.key, request.number)}
                    </span>
                    {request.title}
                  </td>
                  <td className="px-2 py-2">{nameOf(request.requesterId)}</td>
                  <td className="px-2 py-2">
                    <RequestStatusBadge status={request.status} />
                  </td>
                  <td className="px-2 py-2">{priorityLabel(gt, request.priority)}</td>
                  <td className="px-2 py-2 tabular-nums">{request.storyPoints ?? "-"}</td>
                  <td className="px-2 py-2 text-xs text-muted-foreground">
                    {formatDate(request.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Sheet open={open !== null} onOpenChange={(value) => !value && setOpenId(null)}>
        <SheetPopup
          side="right"
          showCloseButton={false}
          className="w-[min(92vw,30rem)] max-w-[30rem]"
        >
          {open ? (
            <RequestDetail
              key={open.id}
              request={open}
              nameOf={nameOf}
              onClose={() => setOpenId(null)}
              onChanged={query.refresh}
            />
          ) : null}
        </SheetPopup>
      </Sheet>
    </div>
  );
}

function RequestDetail({
  request,
  nameOf,
  onClose,
  onChanged,
}: {
  readonly request: AceTaskRequest;
  readonly nameOf: (id: string | null) => string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const { environmentId, product, gates, me } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const canReview = canReviewRequest(gates, request, me);
  const canCancel = canCancelRequest(request, me);

  const act = async (op: "request.approve" | "request.reject" | "request.cancel") => {
    setBusy(true);
    const result = await write(
      op,
      { requestId: request.id },
      op === "request.cancel" ? undefined : note.trim() ? { note: note.trim() } : {},
    );
    setBusy(false);
    if (!result.ok) return aceToast.error(readApiError(result, gt`The request failed.`));
    aceToast.success(
      op === "request.approve"
        ? gt`Request approved`
        : op === "request.reject"
          ? gt`Request rejected`
          : gt`Request cancelled`,
    );
    onChanged();
  };

  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{request.title}</h2>
        <SheetTitle className="sr-only">{request.title}</SheetTitle>
        <RequestStatusBadge status={request.status} />
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <dl>
          {row(gt`Reference`, requestRef(product.key, request.number) ?? "-")}
          {row(
            gt`Description`,
            <span className="whitespace-pre-wrap">{request.description ?? "-"}</span>,
          )}
          {row(
            gt`Justification`,
            <span className="whitespace-pre-wrap">{request.justification || "-"}</span>,
          )}
          {row(gt`Type`, request.type?.replaceAll("_", " ") ?? "-")}
          {row(gt`Due date`, formatDate(request.dueDate) ?? "-")}
          {row(gt`Complexity`, request.complexityPoints ?? "-")}
          {row(gt`Story points`, request.storyPoints ?? "-")}
          {row(
            gt`Proposed assignees`,
            request.proposedAssigneeIds.length === 0
              ? gt`None proposed.`
              : request.proposedAssigneeIds.map(nameOf).join(", "),
          )}
          {row(gt`Reviewer`, nameOf(request.reviewerId))}
          {row(gt`Reviewed at`, formatDateTime(request.reviewedAt) ?? "-")}
          {row(gt`Reviewer note`, request.reviewerNote ?? "-")}
          {row(
            gt`Created task`,
            request.createdTaskNumber !== null
              ? `${product.key ?? "T"}-T-${request.createdTaskNumber}`
              : "-",
          )}
        </dl>
        {canReview ? (
          <div className="mt-4 grid gap-2 border-t pt-4">
            <Textarea
              rows={2}
              placeholder={gt`Reason or instructions…`}
              aria-label={gt`Optional note to the requester`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              <T>Optional note to the requester</T>
            </p>
            <div className="flex gap-2">
              <Button size="sm" disabled={busy} onClick={() => void act("request.approve")}>
                <T>Approve</T>
              </Button>
              <Button
                size="sm"
                variant="destructive-outline"
                disabled={busy}
                onClick={() => void act("request.reject")}
              >
                <T>Reject</T>
              </Button>
            </div>
          </div>
        ) : null}
        {canCancel ? (
          <div className="mt-4 border-t pt-4">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void act("request.cancel")}
            >
              <T>Cancel request</T>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
