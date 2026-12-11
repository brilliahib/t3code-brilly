import { T, useGT } from "gt-react";
import { CopyIcon, ExternalLinkIcon, TrashIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { Textarea } from "../ui/textarea";
import { useDoneCascade } from "./AceTaskDialogs";
import {
  PRIORITIES,
  readComments,
  readSprints,
  readStoryLov,
  readTaskDetail,
  TASK_TYPES,
  taskRef,
  type AceTaskDetail,
} from "./aceModel";
import {
  aceToast,
  AceErrorState,
  AceLoading,
  AceSelect,
  formatDateTime,
  Initials,
  priorityLabel,
  readApiError,
  StatusDot,
  statusLabel,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

/** Task detail as a sheet from the right, opened from Active Sprints and Backlog. */
export function AceTaskDrawer({
  taskId,
  onClose,
}: {
  readonly taskId: string;
  readonly onClose: () => void;
}) {
  const { environmentId } = useAceProduct();
  const detail = useAceRead(environmentId, "task.get", { taskId });
  const task = readTaskDetail(detail.data);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetPopup
        side="right"
        showCloseButton={false}
        className="w-[min(92vw,34rem)] max-w-[34rem]"
      >
        {task ? (
          <TaskDetail
            key={`${task.id}:${detail.dataUpdatedAt}`}
            task={task}
            onClose={onClose}
            onChanged={detail.refresh}
          />
        ) : detail.error ? (
          <AceErrorState error={detail.error} onRetry={detail.refresh} />
        ) : (
          <AceLoading>
            <T>Loading task…</T>
          </AceLoading>
        )}
      </SheetPopup>
    </Sheet>
  );
}

function TaskDetail({
  task,
  onClose,
  onChanged,
}: {
  readonly task: AceTaskDetail;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const { environmentId, product, members, webUrl } = useAceProduct();
  const write = useAceWrite(environmentId);
  const activeTasks = useAceRead(environmentId, "tasks.activeSprint", { productId: product.id });
  const backlogBoard = useAceRead(environmentId, "backlog.board", { productId: product.id });
  const sprintsQuery = useAceRead(environmentId, "backlog.sprints", { productId: product.id });
  const lovQuery = useAceRead(environmentId, "stories.lov", { productId: product.id });
  const commentsQuery = useAceRead(environmentId, "task.comments", { taskId: task.id });
  const refreshAll = () => {
    onChanged();
    activeTasks.refresh();
    backlogBoard.refresh();
  };
  const { confirmDone, dialog: cascadeDialog } = useDoneCascade(refreshAll);
  const sprints = readSprints(sprintsQuery.data);
  const stories = readStoryLov(lovQuery.data);
  const comments = readComments(commentsQuery.data);
  const ref = taskRef(product.key, task);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [status, setStatus] = useState(task.status);
  const [priority, setPriority] = useState(task.priority ?? "MEDIUM");
  const [type, setType] = useState(task.type ?? "");
  const [assignees, setAssignees] = useState<ReadonlyArray<string>>(task.assigneeIds);
  const [storyPoints, setStoryPoints] = useState(
    task.storyPoints === null ? "" : String(task.storyPoints),
  );
  const [complexity, setComplexity] = useState(
    task.complexityPoints === null ? "" : String(task.complexityPoints),
  );
  const [dueDate, setDueDate] = useState(task.dueDate?.slice(0, 10) ?? "");
  const [sprintId, setSprintId] = useState(task.sprintId ?? "");
  const [storyId, setStoryId] = useState(task.userStoryId ?? "");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const changes = (): Record<string, unknown> => {
    const patch: Record<string, unknown> = {};
    if (title.trim() !== task.title) patch.title = title.trim();
    if (description !== (task.description ?? "")) patch.description = description;
    if (status !== task.status) patch.status = status;
    if (priority !== (task.priority ?? "MEDIUM")) patch.priority = priority;
    if (type !== (task.type ?? "") && type) patch.type = type;
    if (
      assignees.length !== task.assigneeIds.length ||
      assignees.some((id) => !task.assigneeIds.includes(id))
    )
      patch.assigneeIds = assignees;
    const sp = storyPoints.trim() === "" ? null : Number(storyPoints);
    if (sp !== task.storyPoints && (sp === null || Number.isFinite(sp))) patch.storyPoints = sp;
    const cp = complexity.trim() === "" ? null : Math.round(Number(complexity));
    if (cp !== task.complexityPoints && (cp === null || Number.isFinite(cp)))
      patch.complexityPoints = cp;
    if (dueDate !== (task.dueDate?.slice(0, 10) ?? "")) patch.dueDate = dueDate || null;
    if (sprintId !== (task.sprintId ?? "")) patch.sprintId = sprintId || null;
    if (storyId !== (task.userStoryId ?? "")) patch.userStoryId = storyId || null;
    return patch;
  };

  const save = async () => {
    const patch = changes();
    if (Object.keys(patch).length === 0) return aceToast.success(gt`No changes to save`);
    const run = async () => {
      setBusy(true);
      const result = await write("task.update", { taskId: task.id }, patch);
      setBusy(false);
      if (!result.ok) {
        aceToast.error(gt`Could not save changes`, result.message);
        return false;
      }
      aceToast.success(gt`Changes saved`);
      refreshAll();
      return true;
    };
    if (patch.status === "DONE" && task.status !== "DONE") {
      const sprint = sprints.find((candidate) => candidate.id === task.sprintId);
      const board = [...readSprints((backlogBoard.data as { sprints?: unknown } | null)?.sprints)];
      const sprintTasks = board.find((candidate) => candidate.id === task.sprintId)?.tasks ?? [];
      return void confirmDone(
        task,
        sprint
          ? {
              id: sprint.id,
              status: sprint.status,
              tasks: sprintTasks.length > 0 ? sprintTasks : [task],
            }
          : null,
        run,
      );
    }
    void run();
  };

  const remove = async () => {
    if (!window.confirm(gt`Delete this task?`)) return;
    const result = await write("task.delete", { taskId: task.id });
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not delete task`));
    aceToast.success(gt`Task deleted`);
    activeTasks.refresh();
    backlogBoard.refresh();
    onClose();
  };

  const addComment = async () => {
    if (!comment.trim()) return;
    const result = await write("comment.create", {}, { body: comment.trim(), taskId: task.id });
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not add comment`));
    setComment("");
    commentsQuery.refresh();
  };

  const webLink = webUrl && product.key ? `${webUrl}/board/${product.key}/tasks/${ref}` : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <StatusDot status={task.status} />
        <span className="font-mono text-xs text-muted-foreground">{ref}</span>
        <SheetTitle className="sr-only">{task.title}</SheetTitle>
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Copy task reference`}
            onClick={() =>
              void writeTextToClipboard(ref).then(() => aceToast.success(gt`Link copied`))
            }
          >
            <CopyIcon />
          </Button>
          {webLink ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Open in ACE`}
              render={<a href={webLink} target="_blank" rel="noreferrer noopener" />}
            >
              <ExternalLinkIcon />
            </Button>
          ) : null}
          <Button
            size="icon-xs"
            variant="ghost-destructive"
            aria-label={gt`Delete task`}
            onClick={() => void remove()}
          >
            <TrashIcon />
          </Button>
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
            <XIcon />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={busy} className="grid gap-4 p-4">
          <Input
            aria-label={gt`Title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label={gt`Status`}>
              <AceSelect
                ariaLabel={gt`Status`}
                className="w-full"
                value={status}
                options={["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"].map((value) => ({
                  value,
                  label: statusLabel(gt, value),
                }))}
                onChange={setStatus}
              />
            </Field>
            <Field label={gt`Priority`}>
              <AceSelect
                ariaLabel={gt`Priority`}
                className="w-full"
                value={priority}
                options={PRIORITIES.map((value) => ({ value, label: priorityLabel(gt, value) }))}
                onChange={setPriority}
              />
            </Field>
            <Field label={gt`Type`}>
              <AceSelect
                ariaLabel={gt`Type`}
                className="w-full"
                value={type}
                options={[
                  ...(type === "" ? [{ value: "", label: "-" }] : []),
                  ...TASK_TYPES.map((value) => ({ value, label: value.replaceAll("_", " ") })),
                ]}
                onChange={setType}
              />
            </Field>
            <Field label={gt`Sprint`}>
              <AceSelect
                ariaLabel={gt`Sprint`}
                className="w-full"
                value={sprintId}
                options={[
                  { value: "", label: gt`Backlog` },
                  ...sprints
                    .filter((sprint) => sprint.status !== "FINISHED" || sprint.id === task.sprintId)
                    .map((sprint) => ({ value: sprint.id, label: sprint.title })),
                ]}
                onChange={setSprintId}
              />
            </Field>
            <Field label={gt`Story points`}>
              <Input
                type="number"
                step="0.001"
                value={storyPoints}
                onChange={(event) => setStoryPoints(event.target.value)}
              />
            </Field>
            <Field label={gt`Complexity`}>
              <Input
                type="number"
                value={complexity}
                onChange={(event) => setComplexity(event.target.value)}
              />
            </Field>
            <Field label={gt`Due date`}>
              <Input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </Field>
            <Field label={gt`User story`}>
              <AceSelect
                ariaLabel={gt`User story`}
                className="w-full"
                value={storyId}
                options={[
                  { value: "", label: gt`No user story` },
                  ...stories.map((story) => ({ value: story.id, label: story.label })),
                ]}
                onChange={setStoryId}
              />
            </Field>
          </div>
          <Field label={gt`Assignees`}>
            <div className="max-h-32 overflow-y-auto rounded-md border p-2">
              {members.map((member) => (
                <label key={member.userId} className="flex items-center gap-2 py-0.5 text-sm">
                  <Checkbox
                    checked={assignees.includes(member.userId)}
                    onCheckedChange={(checked) =>
                      setAssignees((current) =>
                        checked
                          ? [...current, member.userId]
                          : current.filter((id) => id !== member.userId),
                      )
                    }
                  />
                  <Initials name={member.name} avatarUrl={member.avatarUrl} />
                  {member.name}
                </label>
              ))}
            </div>
          </Field>
          <Field label={gt`Description`}>
            <Textarea
              rows={6}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void save()}>
              <T>Save changes</T>
            </Button>
          </div>
          {task.ticketNumbers.length > 0 ? (
            <p className="text-xs text-muted-foreground">{task.ticketNumbers.join(", ")}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {task.creatorName
              ? gt`Created by ${{ name: task.creatorName }} · ${{ when: formatDateTime(task.createdAt) ?? "" }}`
              : formatDateTime(task.createdAt)}
          </p>
        </fieldset>

        <section className="border-t p-4">
          <h3 className="mb-2 text-sm font-medium">
            <T>Comments</T>
          </h3>
          {comments.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <T>No comments yet.</T>
            </p>
          ) : (
            <ul className="mb-3 space-y-3">
              {comments.map((entry) => (
                <li key={entry.id} className="text-sm">
                  <p className="text-xs text-muted-foreground">
                    {entry.author ?? "-"} · {formatDateTime(entry.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap">{entry.body}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-2">
            <Textarea
              rows={2}
              aria-label={gt`Add a comment`}
              placeholder={gt`Add a comment`}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="outline"
                disabled={!comment.trim()}
                onClick={() => void addComment()}
              >
                <T>Comment</T>
              </Button>
            </div>
          </div>
        </section>

        {task.activity.length > 0 ? (
          <section className="border-t p-4">
            <h3 className="mb-2 text-sm font-medium">
              <T>Activity</T>
            </h3>
            <ul className="space-y-1.5">
              {task.activity.slice(0, 40).map((entry) => (
                <li key={entry.id} className="text-xs">
                  <span className="font-medium">{entry.actor ?? "-"}</span>{" "}
                  <span className="text-muted-foreground">{entry.text}</span>{" "}
                  <span className="text-muted-foreground/70">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      {cascadeDialog}
    </div>
  );
}

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
