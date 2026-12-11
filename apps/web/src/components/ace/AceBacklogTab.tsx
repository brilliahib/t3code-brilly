import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  ChevronRightIcon,
  ClockIcon,
  GripVerticalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  TrashIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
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
import { AceTaskFormDialog, useDoneCascade, type TaskFormTarget } from "./AceTaskDialogs";
import {
  canChangeSprintStatus,
  groupTasksByStory,
  moveTasksOnSprintBoard,
  NOT_IN_STORY,
  readSprintBoard,
  readStoryLov,
  resolveDragTaskIds,
  sprintDropId,
  sprintDue,
  sprintIdFromDropId,
  storyRef,
  taskRef,
  UNASSIGNED_DROP_ID,
  type AceSprint,
  type AceSprintBoard,
  type AceTask,
} from "./aceModel";
import type { AceSearch } from "./aceSearch";
import {
  aceToast,
  AceErrorState,
  AceLoading,
  AceSelect,
  AvatarStack,
  formatDate,
  formatDateTime,
  peopleFor,
  readApiError,
  sprintStatusLabel,
  statusLabel,
  todayIso,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

const STORY_DRAG_PREFIX = "story-";
const TASK_DRAG_PREFIX = "task-";

/** Sprint drop zones win over the rows inside them, so a row never swallows a drop. */
const sprintDropCollision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const zones = hits.filter((hit) => String(hit.id).startsWith("sprint-drop-"));
  return zones.length > 0 ? zones : hits;
};

const twoMonthsAgo = () => {
  const date = new Date();
  date.setMonth(date.getMonth() - 2);
  return date.toISOString().slice(0, 10);
};

interface DragState {
  readonly taskIds: ReadonlyArray<string>;
  readonly fromStory: boolean;
  readonly label: string;
}

export function AceBacklogTab() {
  const gt = useGT();
  const { environmentId, product, gates, members, openTask } = useAceProduct();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const showFinished = search.showFinished === "1";
  const finishedFrom = search.finishedFrom ?? twoMonthsAgo();
  const finishedTo = search.finishedTo ?? todayIso();
  const boardQuery = useAceRead(environmentId, "backlog.board", { productId: product.id });
  const finishedQuery = useAceRead(
    environmentId,
    "backlog.finishedBoard",
    showFinished
      ? { productId: product.id, startDateFrom: finishedFrom, startDateTo: finishedTo }
      : null,
  );
  const lovQuery = useAceRead(environmentId, "stories.lov", { productId: product.id });
  const write = useAceWrite(environmentId);
  const [optimistic, setOptimistic] = useState<{ board: AceSprintBoard; at: number } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [form, setForm] = useState<TaskFormTarget | null>(null);
  const [sprintForm, setSprintForm] = useState<{
    sprint: AceSprint | null;
    taskIds: string[];
  } | null>(null);
  const [finishing, setFinishing] = useState<{ sprint: AceSprint; incomplete: number } | null>(
    null,
  );
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const refresh = () => {
    boardQuery.refresh();
    if (showFinished) finishedQuery.refresh();
  };
  const { confirmDone, dialog: cascadeDialog } = useDoneCascade(refresh);

  const serverBoard = readSprintBoard(boardQuery.data);
  const board =
    optimistic && optimistic.at > boardQuery.dataUpdatedAt ? optimistic.board : serverBoard;
  const finishedSprints = showFinished ? readSprintBoard(finishedQuery.data).sprints : [];
  const stories = readStoryLov(lovQuery.data);
  const allSprints = [...board.sprints, ...finishedSprints];
  const allTasks = [...allSprints.flatMap((sprint) => sprint.tasks), ...board.unassignedTasks];
  const findTask = (id: string) => allTasks.find((task) => task.id === id);
  const sprintOf = (id: string | null) => allSprints.find((sprint) => sprint.id === id) ?? null;
  const isLockedTask = (id: string) =>
    sprintOf(findTask(id)?.sprintId ?? null)?.status === "FINISHED";

  const setSearch = (patch: Partial<AceSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  const needle = search.q?.trim().toLowerCase() ?? "";
  const assigneeFilter = search.assignee?.split(",").filter(Boolean) ?? [];
  const matches = (task: AceTask) =>
    (!needle ||
      task.title.toLowerCase().includes(needle) ||
      taskRef(product.key, task).toLowerCase().includes(needle)) &&
    (assigneeFilter.length === 0 || task.assigneeIds.some((id) => assigneeFilter.includes(id)));

  const assign = async (state: DragState, sprintId: string | null) => {
    const taskIds = [...state.taskIds];
    if (taskIds.some(isLockedTask)) return;
    if (sprintId && sprintOf(sprintId)?.status === "FINISHED") return;
    if (taskIds.every((id) => (findTask(id)?.sprintId ?? null) === sprintId)) return;
    setOptimistic(() => ({
      board: moveTasksOnSprintBoard(board, taskIds, sprintId),
      at: Date.now(),
    }));
    const result = await write(
      "backlog.assignTasks",
      {},
      { productId: product.id, taskIds, sprintId },
    );
    if (!result.ok) {
      setOptimistic(null);
      aceToast.error(readApiError(result, gt`Failed to assign tasks`));
      return;
    }
    const count = taskIds.length;
    aceToast.success(
      state.fromStory
        ? sprintId
          ? gt`Moved ${{ count }} task(s) from user story into sprint`
          : gt`Moved ${{ count }} task(s) from user story to backlog`
        : sprintId
          ? gt`Moved ${{ count }} task(s) into sprint`
          : gt`Moved ${{ count }} task(s) out of sprint`,
    );
    setSelected(new Set());
    setHighlighted(new Set(taskIds));
    setTimeout(() => setHighlighted(new Set()), 900);
    refresh();
  };

  const onDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (id.startsWith(TASK_DRAG_PREFIX)) {
      const taskId = id.slice(TASK_DRAG_PREFIX.length);
      const taskIds = resolveDragTaskIds(taskId, selected);
      if (taskIds.some(isLockedTask)) return setDrag(null);
      const task = findTask(taskId);
      setDrag({
        taskIds,
        fromStory: false,
        label: taskIds.length > 1 ? gt`${{ count: taskIds.length }} tasks` : (task?.title ?? ""),
      });
    } else {
      const data = event.active.data.current as { taskIds?: string[]; label?: string } | undefined;
      const taskIds = data?.taskIds ?? [];
      if (taskIds.some(isLockedTask)) return setDrag(null);
      setDrag({ taskIds, fromStory: true, label: data?.label ?? "" });
    }
  };
  const onDragEnd = (event: DragEndEvent) => {
    const state = drag;
    setDrag(null);
    if (!state || state.taskIds.length === 0) return;
    const overId = event.over ? String(event.over.id) : null;
    if (!overId || !overId.startsWith("sprint-drop-")) return;
    void assign(state, sprintIdFromDropId(overId));
  };

  const updateTask = async (task: AceTask, patch: Record<string, unknown>) => {
    const run = async () => {
      const result = await write("task.update", { taskId: task.id }, patch);
      if (!result.ok) {
        aceToast.error(gt`Could not save changes`);
        return false;
      }
      refresh();
      return true;
    };
    if (patch.status === "DONE" && task.status !== "DONE") {
      const sprint = sprintOf(task.sprintId);
      return void confirmDone(task, sprint, run);
    }
    void run();
  };

  const changeSprintStatus = async (sprint: AceSprint, status: string) => {
    const result = await write("sprint.update", { sprintId: sprint.id }, { status });
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not update sprint`));
    aceToast.success(gt`Sprint updated`);
    refresh();
  };
  const finishSprint = async (sprint: AceSprint, moveTo: string | null | undefined) => {
    const result = await write(
      "sprint.update",
      { sprintId: sprint.id },
      moveTo === undefined
        ? { status: "FINISHED" }
        : { status: "FINISHED", moveIncompleteTasksTo: moveTo },
    );
    if (!result.ok) {
      if (result.incompleteTaskCount !== null && moveTo === undefined)
        return setFinishing({ sprint, incomplete: result.incompleteTaskCount });
      return aceToast.error(readApiError(result, gt`Could not finish sprint`));
    }
    setFinishing(null);
    aceToast.success(gt`Sprint finished`);
    refresh();
  };
  const deleteSprint = async (sprint: AceSprint) => {
    if (!window.confirm(gt`Delete this sprint?`)) return;
    const result = await write("sprint.delete", { sprintId: sprint.id });
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not delete sprint`));
    aceToast.success(gt`Sprint deleted`);
    refresh();
  };

  if (boardQuery.data === null)
    return boardQuery.error ? (
      <AceErrorState error={boardQuery.error} onRetry={boardQuery.refresh} />
    ) : (
      <AceLoading>
        <T>Loading backlog…</T>
      </AceLoading>
    );

  const sections: Array<{
    readonly dropId: string;
    readonly sprint: AceSprint | null;
    readonly tasks: AceTask[];
  }> = [
    ...board.sprints.map((sprint) => ({
      dropId: sprintDropId(sprint.id),
      sprint,
      tasks: sprint.tasks,
    })),
    ...finishedSprints.map((sprint) => ({
      dropId: sprintDropId(sprint.id),
      sprint,
      tasks: sprint.tasks,
    })),
    { dropId: UNASSIGNED_DROP_ID, sprint: null, tasks: board.unassignedTasks },
  ];
  const toggleSelect = (id: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Input
          size="sm"
          type="search"
          className="w-48"
          value={search.q ?? ""}
          onChange={(event) => setSearch({ q: event.target.value || undefined })}
          placeholder={gt`Search tasks`}
          aria-label={gt`Search tasks`}
        />
        <AceSelect
          ariaLabel={gt`Assignee`}
          value={assigneeFilter[0] ?? ""}
          options={[
            { value: "", label: gt`All assignees` },
            ...members.map((member) => ({ value: member.userId, label: member.name })),
          ]}
          onChange={(value) => setSearch({ assignee: value || undefined })}
        />
        <label className="flex items-center gap-2 text-xs">
          <Checkbox
            checked={showFinished}
            onCheckedChange={(checked) => setSearch({ showFinished: checked ? "1" : undefined })}
          />
          <T>Show finished sprints</T>
        </label>
        {showFinished ? (
          <>
            <Input
              size="sm"
              type="date"
              className="w-36"
              aria-label={gt`Finished from`}
              value={finishedFrom}
              onChange={(event) => setSearch({ finishedFrom: event.target.value || undefined })}
            />
            <Input
              size="sm"
              type="date"
              className="w-36"
              aria-label={gt`Finished to`}
              value={finishedTo}
              onChange={(event) => setSearch({ finishedTo: event.target.value || undefined })}
            />
          </>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Refresh backlog`}
            onClick={refresh}
          >
            <RefreshCwIcon />
          </Button>
          {gates.canManage ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => setSprintForm({ sprint: null, taskIds: [] })}
            >
              <PlusIcon />
              <T>Create sprint</T>
            </Button>
          ) : null}
        </div>
      </div>
      {selected.size > 0 ? (
        <div className="flex items-center gap-2 border-b bg-info/8 px-4 py-1.5 text-xs">
          <span>
            <T>
              <Var>{selected.size}</Var> task(s) selected. Drag one of the selected tasks from the
              card to move them together.
            </T>
          </span>
          {gates.canManage ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => setSprintForm({ sprint: null, taskIds: [...selected] })}
            >
              <T>Create sprint from selection</T>
            </Button>
          ) : null}
          <Button size="xs" variant="ghost-muted" onClick={() => setSelected(new Set())}>
            <T>Clear selection</T>
          </Button>
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={sprintDropCollision}
        onDragStart={onDragStart}
        onDragCancel={() => setDrag(null)}
        onDragEnd={onDragEnd}
      >
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {sections.map(({ dropId, sprint, tasks }) => (
            <SprintSection
              key={dropId}
              dropId={dropId}
              sprint={sprint}
              tasks={tasks.filter(matches)}
              total={tasks.length}
              collapsed={collapsed.has(dropId)}
              onToggle={() =>
                setCollapsed((current) => {
                  const next = new Set(current);
                  if (next.has(dropId)) next.delete(dropId);
                  else next.add(dropId);
                  return next;
                })
              }
              selected={selected}
              highlighted={highlighted}
              onSelect={toggleSelect}
              onOpen={openTask}
              onUpdate={updateTask}
              onAdd={
                gates.canUseInlineAdd && sprint?.status !== "FINISHED"
                  ? () =>
                      setForm({
                        mode: gates.canCreateTaskDirectly || gates.canManage ? "task" : "request",
                        sprintId: sprint?.id ?? null,
                      })
                  : null
              }
              manage={
                sprint && gates.canManage
                  ? {
                      edit: () => setSprintForm({ sprint, taskIds: [] }),
                      start:
                        sprint.status === "NOT_STARTED"
                          ? () => void changeSprintStatus(sprint, "STARTED")
                          : null,
                      finish:
                        sprint.status === "STARTED"
                          ? () => void finishSprint(sprint, undefined)
                          : null,
                      reopen:
                        sprint.status === "FINISHED" && canChangeSprintStatus(gates, sprint)
                          ? () => void changeSprintStatus(sprint, "STARTED")
                          : null,
                      remove: sprint.status !== "FINISHED" ? () => void deleteSprint(sprint) : null,
                    }
                  : null
              }
            />
          ))}
        </div>
        <DragOverlay>
          {drag ? (
            <div className="rounded-md border bg-background px-3 py-2 text-sm shadow-lg">
              {drag.label}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <AceTaskFormDialog
        target={form}
        stories={stories}
        onClose={() => setForm(null)}
        onCreated={refresh}
      />
      <SprintFormDialog state={sprintForm} onClose={() => setSprintForm(null)} onSaved={refresh} />
      <FinishSprintDialog
        state={finishing}
        targets={board.sprints.filter(
          (sprint) => sprint.id !== finishing?.sprint.id && sprint.status !== "FINISHED",
        )}
        onClose={() => setFinishing(null)}
        onFinish={(moveTo) => finishing && void finishSprint(finishing.sprint, moveTo)}
      />
      {cascadeDialog}
    </div>
  );
}

interface SprintActions {
  readonly edit: () => void;
  readonly start: (() => void) | null;
  readonly finish: (() => void) | null;
  readonly reopen: (() => void) | null;
  readonly remove: (() => void) | null;
}

function SprintSection({
  dropId,
  sprint,
  tasks,
  total,
  collapsed,
  onToggle,
  selected,
  highlighted,
  onSelect,
  onOpen,
  onUpdate,
  onAdd,
  manage,
}: {
  readonly dropId: string;
  readonly sprint: AceSprint | null;
  readonly tasks: ReadonlyArray<AceTask>;
  readonly total: number;
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  readonly selected: ReadonlySet<string>;
  readonly highlighted: ReadonlySet<string>;
  readonly onSelect: (id: string, checked: boolean) => void;
  readonly onOpen: (id: string) => void;
  readonly onUpdate: (task: AceTask, patch: Record<string, unknown>) => Promise<void> | void;
  readonly onAdd: (() => void) | null;
  readonly manage: SprintActions | null;
}) {
  const gt = useGT();
  const { product } = useAceProduct();
  const locked = sprint?.status === "FINISHED";
  const { setNodeRef, isOver } = useDroppable({ id: dropId, disabled: locked });
  const due = sprint ? sprintDue(sprint, todayIso()) : null;
  return (
    <section
      ref={setNodeRef}
      className={cn(
        "rounded-lg border",
        isOver && !locked && "ring-2 ring-ring/40",
        locked && "opacity-80",
      )}
    >
      <header className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex min-w-0 items-center gap-1.5"
        >
          <ChevronRightIcon
            className={cn("size-3.5 shrink-0 transition-transform", !collapsed && "rotate-90")}
          />
          <span className="truncate text-sm font-medium">
            {sprint ? sprint.title : <T>Backlog</T>}
          </span>
        </button>
        {sprint ? (
          <>
            <Badge
              size="sm"
              variant={
                sprint.status === "STARTED"
                  ? "info"
                  : sprint.status === "FINISHED"
                    ? "success"
                    : "outline"
              }
            >
              {sprintStatusLabel(gt, sprint.status)}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
            </span>
            {due ? (
              <ClockIcon
                aria-label={due === "overdue" ? gt`Overdue` : gt`Due soon`}
                className={cn("size-3.5", due === "overdue" ? "text-destructive" : "text-warning")}
              />
            ) : null}
            {sprint.status === "FINISHED" && sprint.finishedAt ? (
              <span className="text-xs text-muted-foreground">
                {gt`Finished ${{ when: formatDateTime(sprint.finishedAt) ?? "" }} by ${{ who: sprint.finishedByName ?? "-" }}`}
              </span>
            ) : null}
          </>
        ) : null}
        <span className="text-xs text-muted-foreground tabular-nums">{total}</span>
        <div className="ml-auto flex items-center gap-1">
          {manage?.start ? (
            <Button size="xs" variant="outline" onClick={manage.start}>
              <PlayIcon />
              <T>Start sprint</T>
            </Button>
          ) : null}
          {manage?.finish ? (
            <Button size="xs" variant="outline" onClick={manage.finish}>
              <T>Finish sprint</T>
            </Button>
          ) : null}
          {manage?.reopen ? (
            <Button size="xs" variant="ghost-muted" onClick={manage.reopen}>
              <T>Reopen</T>
            </Button>
          ) : null}
          {manage && !locked ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Edit sprint`}
              onClick={manage.edit}
            >
              <PencilIcon />
            </Button>
          ) : null}
          {manage?.remove ? (
            <Button
              size="icon-xs"
              variant="ghost-destructive"
              aria-label={gt`Delete sprint`}
              onClick={manage.remove}
            >
              <TrashIcon />
            </Button>
          ) : null}
          {onAdd ? (
            <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Add task`} onClick={onAdd}>
              <PlusIcon />
            </Button>
          ) : null}
        </div>
      </header>
      {collapsed ? null : tasks.length === 0 ? (
        <p className="border-t px-3 py-3 text-xs text-muted-foreground">
          {sprint ? <T>Drag tasks here to plan this sprint.</T> : <T>No tasks in the backlog.</T>}
        </p>
      ) : (
        <div className="border-t">
          {groupTasksByStory(tasks).map((group) => (
            <StoryGroup
              key={group.key}
              dropId={dropId}
              groupKey={group.key}
              label={
                group.key === NOT_IN_STORY
                  ? gt`Not in a user story`
                  : `${storyRef(product.key, group.story?.storyNumber ?? null) ?? ""} ${group.story?.title ?? ""}`.trim()
              }
              tasks={group.tasks}
              locked={locked}
              selected={selected}
              highlighted={highlighted}
              onSelect={onSelect}
              onOpen={onOpen}
              onUpdate={onUpdate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function StoryGroup({
  dropId,
  groupKey,
  label,
  tasks,
  locked,
  selected,
  highlighted,
  onSelect,
  onOpen,
  onUpdate,
}: {
  readonly dropId: string;
  readonly groupKey: string;
  readonly label: string;
  readonly tasks: ReadonlyArray<AceTask>;
  readonly locked: boolean;
  readonly selected: ReadonlySet<string>;
  readonly highlighted: ReadonlySet<string>;
  readonly onSelect: (id: string, checked: boolean) => void;
  readonly onOpen: (id: string) => void;
  readonly onUpdate: (task: AceTask, patch: Record<string, unknown>) => Promise<void> | void;
}) {
  const gt = useGT();
  const draggableGroup = groupKey !== NOT_IN_STORY && !locked;
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `${STORY_DRAG_PREFIX}${dropId}|${groupKey}`,
    disabled: !draggableGroup,
    data: { taskIds: tasks.map((task) => task.id), label },
  });
  return (
    <div className="border-b last:border-b-0">
      <div
        ref={setNodeRef}
        className={cn(
          "flex items-center gap-2 bg-muted/30 px-3 py-1 text-xs text-muted-foreground",
          draggableGroup && "cursor-grab",
        )}
        {...(draggableGroup ? { ...attributes, ...listeners } : {})}
        aria-label={draggableGroup ? gt`Drag user story ${{ story: label }}` : undefined}
      >
        {draggableGroup ? <GripVerticalIcon className="size-3" /> : null}
        <span className="truncate">{label}</span>
        <span className="tabular-nums">{tasks.length}</span>
      </div>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          locked={locked}
          selected={selected.has(task.id)}
          highlighted={highlighted.has(task.id)}
          onSelect={onSelect}
          onOpen={onOpen}
          onUpdate={onUpdate}
        />
      ))}
    </div>
  );
}

function TaskRow({
  task,
  locked,
  selected,
  highlighted,
  onSelect,
  onOpen,
  onUpdate,
}: {
  readonly task: AceTask;
  readonly locked: boolean;
  readonly selected: boolean;
  readonly highlighted: boolean;
  readonly onSelect: (id: string, checked: boolean) => void;
  readonly onOpen: (id: string) => void;
  readonly onUpdate: (task: AceTask, patch: Record<string, unknown>) => Promise<void> | void;
}) {
  const gt = useGT();
  const { product, members } = useAceProduct();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${TASK_DRAG_PREFIX}${task.id}`,
    disabled: locked,
  });
  const [sp, setSp] = useState(task.storyPoints === null ? "" : String(task.storyPoints));
  const [cp, setCp] = useState(task.complexityPoints === null ? "" : String(task.complexityPoints));
  const commitNumber = (
    field: "storyPoints" | "complexityPoints",
    raw: string,
    current: number | null,
  ) => {
    const value = raw.trim() === "" ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return;
    if (value === current) return;
    void onUpdate(task, {
      [field]: field === "complexityPoints" && value !== null ? Math.round(value) : value,
    });
  };
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent/40",
        isDragging && "opacity-40",
        highlighted && "bg-info/10",
        selected && "bg-accent/60",
      )}
    >
      <Checkbox
        checked={selected}
        disabled={locked}
        onCheckedChange={(checked) => onSelect(task.id, checked === true)}
        aria-label={gt`Select ${{ task: taskRef(product.key, task) }}`}
      />
      <span
        className={cn("text-muted-foreground", !locked && "cursor-grab")}
        {...(locked ? {} : { ...attributes, ...listeners })}
      >
        <GripVerticalIcon className="size-3.5" />
      </span>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        onClick={() => onOpen(task.id)}
      >
        <span className="font-mono text-2xs text-muted-foreground">
          {taskRef(product.key, task)}
        </span>
        <span className="truncate">{task.title}</span>
      </button>
      <AceSelect
        ariaLabel={gt`Status`}
        className="min-w-28"
        disabled={locked}
        value={task.status}
        options={["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"].map((value) => ({
          value,
          label: statusLabel(gt, value),
        }))}
        onChange={(value) => void onUpdate(task, { status: value })}
      />
      <AceSelect
        ariaLabel={gt`Assignee`}
        className="min-w-28 max-w-36"
        disabled={locked}
        value={task.assigneeIds[0] ?? ""}
        options={[
          { value: "", label: gt`Unassigned` },
          ...members.map((member) => ({ value: member.userId, label: member.name })),
        ]}
        onChange={(value) => void onUpdate(task, { assigneeIds: value ? [value] : [] })}
      />
      <AvatarStack people={peopleFor(task.assigneeIds.slice(1), members, task.assignees)} />
      <Input
        size="sm"
        type="number"
        className="w-14"
        aria-label={gt`Story points`}
        disabled={locked}
        value={sp}
        onChange={(event) => setSp(event.target.value)}
        onBlur={() => commitNumber("storyPoints", sp, task.storyPoints)}
      />
      <Input
        size="sm"
        type="number"
        className="w-14"
        aria-label={gt`Complexity points`}
        disabled={locked}
        value={cp}
        onChange={(event) => setCp(event.target.value)}
        onBlur={() => commitNumber("complexityPoints", cp, task.complexityPoints)}
      />
    </div>
  );
}

function SprintFormDialog({
  state,
  onClose,
  onSaved,
}: {
  readonly state: {
    readonly sprint: AceSprint | null;
    readonly taskIds: ReadonlyArray<string>;
  } | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup>
        {state ? <SprintForm state={state} onClose={onClose} onSaved={onSaved} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function SprintForm({
  state,
  onClose,
  onSaved,
}: {
  readonly state: { readonly sprint: AceSprint | null; readonly taskIds: ReadonlyArray<string> };
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [title, setTitle] = useState(state.sprint?.title ?? "");
  const [startDate, setStartDate] = useState(state.sprint?.startDate?.slice(0, 10) ?? todayIso());
  const [endDate, setEndDate] = useState(state.sprint?.endDate?.slice(0, 10) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!title.trim()) return setError(gt`Title is required.`);
    if (!startDate || !endDate) return setError(gt`Pick a start and an end date.`);
    if (startDate > endDate) return setError(gt`Start date must be on or before end date`);
    setBusy(true);
    setError(null);
    const body = { title: title.trim(), startDate, endDate };
    const result = state.sprint
      ? await write("sprint.update", { sprintId: state.sprint.id }, body)
      : await write("sprint.create", {}, { productId: product.id, ...body });
    if (!result.ok) {
      setBusy(false);
      return setError(readApiError(result, gt`Could not save sprint`));
    }
    if (!state.sprint && state.taskIds.length > 0) {
      const created = result.data as { id?: unknown } | null;
      const sprintId = typeof created?.id === "string" ? created.id : null;
      if (sprintId) {
        const moved = await write(
          "backlog.assignTasks",
          {},
          {
            productId: product.id,
            taskIds: state.taskIds,
            sprintId,
          },
        );
        setBusy(false);
        if (!moved.ok) aceToast.error(readApiError(moved, gt`Failed to assign tasks`));
        else
          aceToast.success(gt`Sprint created and ${{ count: state.taskIds.length }} task(s) moved`);
        onSaved();
        return onClose();
      }
    }
    setBusy(false);
    aceToast.success(state.sprint ? gt`Sprint updated` : gt`Sprint created`);
    onSaved();
    onClose();
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>{state.sprint ? <T>Edit sprint</T> : <T>Create sprint</T>}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <fieldset disabled={busy} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="ace-sprint-title">
              <T>Title</T>
            </Label>
            <Input
              id="ace-sprint-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ace-sprint-start">
                <T>Start date</T>
              </Label>
              <Input
                id="ace-sprint-start"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ace-sprint-end">
                <T>End date</T>
              </Label>
              <Input
                id="ace-sprint-end"
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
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
          <T>Save</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

function FinishSprintDialog({
  state,
  targets,
  onClose,
  onFinish,
}: {
  readonly state: { readonly sprint: AceSprint; readonly incomplete: number } | null;
  readonly targets: ReadonlyArray<AceSprint>;
  readonly onClose: () => void;
  readonly onFinish: (moveTo: string | null) => void;
}) {
  const gt = useGT();
  const [target, setTarget] = useState("");
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Finish sprint</T>
          </DialogTitle>
          <DialogDescription>
            {gt`${{ count: state?.incomplete ?? 0 }} task(s) are not Done. Where should they go?`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <AceSelect
            ariaLabel={gt`Move incomplete tasks to`}
            className="w-full"
            value={target}
            options={[
              { value: "", label: gt`Backlog` },
              ...targets.map((sprint) => ({ value: sprint.id, label: sprint.title })),
            ]}
            onChange={setTarget}
          />
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button onClick={() => onFinish(target === "" ? null : target)}>
            <T>Finish sprint</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
