import { T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import {
  evaluateTaskDoneCascade,
  PRIORITIES,
  readStory,
  TASK_TYPES,
  type AceStoryOption,
  type AceTask,
  type DoneCascade,
  type KanbanStatus,
} from "./aceModel";
import {
  aceToast,
  AceSelect,
  priorityLabel,
  readApiError,
  statusLabel,
  useAceFetch,
  useAceProduct,
  useAceWrite,
} from "./aceShared";

type CascadeChoice = "later" | "userStory" | "sprint" | "both";

/**
 * ace-web's useTaskDoneCascadeConfirm: before a task becomes Done, offer to close its user story
 * and sprint when it is the last open task in them. The task moves whatever is chosen.
 */
export function useDoneCascade(onChanged: () => void) {
  const gt = useGT();
  const { environmentId } = useAceProduct();
  const fetchAce = useAceFetch(environmentId);
  const write = useAceWrite(environmentId);
  const [pending, setPending] = useState<{
    readonly cascade: DoneCascade;
    readonly run: () => Promise<boolean>;
  } | null>(null);

  const confirmDone = async (
    task: AceTask,
    sprint: {
      readonly id: string;
      readonly status: string;
      readonly tasks: ReadonlyArray<Pick<AceTask, "id" | "status">>;
    } | null,
    run: () => Promise<boolean>,
  ) => {
    const story = task.userStoryId
      ? readStory(await fetchAce("story.get", { storyId: task.userStoryId }))
      : null;
    const cascade = evaluateTaskDoneCascade(
      task,
      story ? { status: story.status, tasks: story.tasks } : null,
      sprint,
    );
    if (cascade.story === null && cascade.sprint === null) {
      await run();
      return;
    }
    setPending({ cascade, run });
  };

  const choose = async (choice: CascadeChoice) => {
    const current = pending;
    setPending(null);
    if (current === null) return;
    const moved = await current.run();
    if (!moved || choice === "later") return;
    const closeStory = (choice === "userStory" || choice === "both") && current.cascade.story;
    const closeSprint = (choice === "sprint" || choice === "both") && current.cascade.sprint;
    const results = await Promise.all([
      closeStory
        ? write("story.update", { storyId: closeStory.id }, { status: "DONE" })
        : Promise.resolve(null),
      closeSprint
        ? write("sprint.update", { sprintId: closeSprint.id }, { status: "FINISHED" })
        : Promise.resolve(null),
    ]);
    const failed = results.find((result) => result !== null && !result.ok);
    if (failed) aceToast.error(readApiError(failed, gt`Could not update user story or sprint`));
    else if (closeStory && closeSprint) aceToast.success(gt`User story and sprint updated`);
    else if (closeStory) aceToast.success(gt`User story marked as Done`);
    else if (closeSprint) aceToast.success(gt`Sprint marked as finished`);
    onChanged();
  };

  const dialog: ReactNode = (
    <Dialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Close more than this task?</T>
          </DialogTitle>
          <DialogDescription>
            {pending?.cascade.story && pending.cascade.sprint ? (
              <T>This is the last open task in its user story and its sprint.</T>
            ) : pending?.cascade.story ? (
              <T>This is the last open task in its user story.</T>
            ) : (
              <T>This is the last open task in its sprint.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap">
          <Button variant="ghost" onClick={() => void choose("later")}>
            <T>Only the task</T>
          </Button>
          {pending?.cascade.story ? (
            <Button variant="outline" onClick={() => void choose("userStory")}>
              <T>Mark user story Done</T>
            </Button>
          ) : null}
          {pending?.cascade.sprint ? (
            <Button variant="outline" onClick={() => void choose("sprint")}>
              <T>Finish sprint</T>
            </Button>
          ) : null}
          {pending?.cascade.story && pending.cascade.sprint ? (
            <Button onClick={() => void choose("both")}>
              <T>Both</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );

  return { confirmDone, dialog };
}

export interface TaskFormTarget {
  readonly mode: "task" | "request";
  readonly status?: KanbanStatus;
  readonly sprintId?: string | null;
  readonly userStoryId?: string | null;
}

/** New task (POST /tasks) or Request task (POST /task-requests): the same form, two endpoints. */
export function AceTaskFormDialog({
  target,
  stories,
  onClose,
  onCreated,
}: {
  readonly target: TaskFormTarget | null;
  readonly stories: ReadonlyArray<AceStoryOption>;
  readonly onClose: () => void;
  readonly onCreated: () => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        {target ? (
          <TaskForm target={target} stories={stories} onClose={onClose} onCreated={onCreated} />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function TaskForm({
  target,
  stories,
  onClose,
  onCreated,
}: {
  readonly target: TaskFormTarget;
  readonly stories: ReadonlyArray<AceStoryOption>;
  readonly onClose: () => void;
  readonly onCreated: () => void;
}) {
  const gt = useGT();
  const { environmentId, product, members } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [justification, setJustification] = useState("");
  const [type, setType] = useState<string>("DEVELOPMENT");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [status, setStatus] = useState<string>(target.status ?? "TODO");
  const [storyId, setStoryId] = useState(target.userStoryId ?? "");
  const [storyPoints, setStoryPoints] = useState("");
  const [complexity, setComplexity] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assignees, setAssignees] = useState<ReadonlyArray<string>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRequest = target.mode === "request";

  const submit = async () => {
    const points = Number(storyPoints);
    if (title.trim().length === 0) return setError(gt`Title is required.`);
    if (storyPoints.trim() === "" || !Number.isFinite(points) || points < 0 || points > 999.999)
      return setError(gt`Story points must be between 0 and 999.999.`);
    if (isRequest && justification.trim().length === 0)
      return setError(gt`Justification is required.`);
    const complexityValue = complexity.trim() === "" ? null : Math.round(Number(complexity));
    setBusy(true);
    setError(null);
    const common = {
      productId: product.id,
      title: title.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      type,
      priority,
      storyPoints: points,
      complexityPoints: Number.isFinite(complexityValue) ? complexityValue : null,
      ...(storyId ? { userStoryId: storyId } : {}),
      ...(dueDate ? { dueDate } : {}),
    };
    const result = isRequest
      ? await write(
          "request.create",
          {},
          {
            ...common,
            justification: justification.trim(),
            proposedAssigneeIds: assignees,
          },
        )
      : await write(
          "task.create",
          {},
          {
            ...common,
            status,
            assigneeIds: assignees,
            ...(target.sprintId !== undefined ? { sprintId: target.sprintId } : {}),
          },
        );
    setBusy(false);
    if (!result.ok) {
      setError(readApiError(result, gt`Could not save changes`));
      return;
    }
    aceToast.success(
      isRequest
        ? gt`Task request submitted. An owner or manager will review it.`
        : gt`Task created`,
    );
    onCreated();
    onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{isRequest ? <T>Request task</T> : <T>New Task</T>}</DialogTitle>
        {isRequest ? (
          <DialogDescription>
            <T>An owner or manager reviews requests before they become tasks.</T>
          </DialogDescription>
        ) : null}
      </DialogHeader>
      <DialogPanel>
        <fieldset disabled={busy} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="ace-task-title">
              <T>Title</T>
            </Label>
            <Input
              id="ace-task-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ace-task-description">
              <T>Description</T>
            </Label>
            <Textarea
              id="ace-task-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
            />
          </div>
          {isRequest ? (
            <div className="grid gap-1.5">
              <Label htmlFor="ace-task-justification">
                <T>Justification</T>
              </Label>
              <Textarea
                id="ace-task-justification"
                value={justification}
                onChange={(event) => setJustification(event.target.value)}
                rows={2}
              />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <AceSelect
              ariaLabel={gt`Type`}
              value={type}
              options={TASK_TYPES.map((value) => ({ value, label: value.replaceAll("_", " ") }))}
              onChange={setType}
            />
            <AceSelect
              ariaLabel={gt`Priority`}
              value={priority}
              options={PRIORITIES.map((value) => ({ value, label: priorityLabel(gt, value) }))}
              onChange={setPriority}
            />
            {!isRequest ? (
              <AceSelect
                ariaLabel={gt`Status`}
                value={status}
                options={["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"].map((value) => ({
                  value,
                  label: statusLabel(gt, value),
                }))}
                onChange={setStatus}
              />
            ) : null}
          </div>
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
          <div className="grid grid-cols-3 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ace-task-sp">
                <T>Story points</T>
              </Label>
              <Input
                id="ace-task-sp"
                type="number"
                step="0.001"
                min={0}
                value={storyPoints}
                onChange={(event) => setStoryPoints(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ace-task-cp">
                <T>Complexity</T>
              </Label>
              <Input
                id="ace-task-cp"
                type="number"
                min={0}
                max={100}
                value={complexity}
                onChange={(event) => setComplexity(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ace-task-due">
                <T>Due date</T>
              </Label>
              <Input
                id="ace-task-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <p className="text-sm font-medium">
              {isRequest ? <T>Proposed assignees</T> : <T>Assignees</T>}
            </p>
            <div className="max-h-36 overflow-y-auto rounded-md border p-2">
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
                  {member.name}
                </label>
              ))}
            </div>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </fieldset>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={busy}>
          {isRequest ? <T>Submit request</T> : <T>Create task</T>}
        </Button>
      </DialogFooter>
    </form>
  );
}
