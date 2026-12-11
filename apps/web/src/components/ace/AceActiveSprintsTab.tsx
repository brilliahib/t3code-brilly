import {
  closestCorners,
  DndContext,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { AceTaskFormDialog, useDoneCascade, type TaskFormTarget } from "./AceTaskDialogs";
import {
  computeKanbanMove,
  groupKanban,
  isKanbanStatus,
  PRIORITIES,
  readModules,
  readSprints,
  readStoryLov,
  readTasks,
  storyRef,
  taskRef,
  type AceTask,
  type KanbanDrop,
  type KanbanStatus,
} from "./aceModel";
import type { AceSearch } from "./aceSearch";
import {
  aceToast,
  AceErrorState,
  AceLoading,
  AceSelect,
  AvatarStack,
  peopleFor,
  priorityLabel,
  PriorityText,
  StatusDot,
  statusLabel,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

const COLUMN_PREFIX = "column:";
const HIGHLIGHT_MS = 900;

interface Override {
  readonly status: string;
  readonly position: number;
  readonly at: number;
}

export function AceActiveSprintsTab() {
  const gt = useGT();
  const { environmentId, product, members, columns, gates, openTask } = useAceProduct();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const tasksQuery = useAceRead(environmentId, "tasks.activeSprint", { productId: product.id });
  const modulesQuery = useAceRead(environmentId, "modules", {
    productId: product.id,
    lean: "true",
  });
  const lovQuery = useAceRead(environmentId, "stories.lov", { productId: product.id });
  const sprintsQuery = useAceRead(environmentId, "backlog.sprints", { productId: product.id });
  const write = useAceWrite(environmentId);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Override>>(new Map());
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [form, setForm] = useState<TaskFormTarget | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const refreshTasks = () => tasksQuery.refresh();
  const { confirmDone, dialog: cascadeDialog } = useDoneCascade(refreshTasks);

  const stories = readStoryLov(lovQuery.data);
  const modules = readModules(modulesQuery.data);
  const startedSprints = readSprints(sprintsQuery.data).filter(
    (sprint) => sprint.status === "STARTED",
  );
  const serverTasks = readTasks(tasksQuery.data);
  const tasks = serverTasks.map((task) => {
    const override = overrides.get(task.id);
    return override && override.at > tasksQuery.dataUpdatedAt
      ? { ...task, status: override.status, position: override.position }
      : task;
  });

  const setSearch = (patch: Partial<AceSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  const assigneeFilter = search.asAssignee?.split(",").filter(Boolean) ?? [];
  const needle = search.asQ?.trim().toLowerCase() ?? "";
  const storyModule = (task: AceTask) =>
    stories.find((story) => story.id === task.userStoryId)?.moduleId ?? null;
  const visible = tasks.filter((task) => {
    if (needle) {
      const ref = taskRef(product.key, task).toLowerCase();
      if (!task.title.toLowerCase().includes(needle) && !ref.includes(needle)) return false;
    }
    if (search.asPriority && (task.priority ?? "MEDIUM") !== search.asPriority) return false;
    if (search.asStory && task.userStoryId !== search.asStory) return false;
    if (search.asModule && storyModule(task) !== search.asModule) return false;
    if (assigneeFilter.length > 0 && !task.assigneeIds.some((id) => assigneeFilter.includes(id)))
      return false;
    return true;
  });
  const grouped = groupKanban(visible, columns);
  const tasksIn = (status: KanbanStatus) => grouped[status];

  const runMove = async (task: AceTask, status: KanbanStatus, position: number) => {
    setOverrides((current) => new Map(current).set(task.id, { status, position, at: Date.now() }));
    const result = await write("task.move", { taskId: task.id }, { status, position });
    if (!result.ok) {
      setOverrides((current) => {
        const next = new Map(current);
        next.delete(task.id);
        return next;
      });
      aceToast.error(gt`Could not move task`);
      return false;
    }
    setHighlighted(task.id);
    setTimeout(() => setHighlighted((id) => (id === task.id ? null : id)), HIGHLIGHT_MS);
    document.getElementById(`ace-task-${task.id}`)?.scrollIntoView({ block: "nearest" });
    tasksQuery.refresh();
    return true;
  };

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const task = visible.find((candidate) => candidate.id === event.active.id);
    const overId = event.over ? String(event.over.id) : null;
    if (!task || overId === null) return;
    let drop: KanbanDrop | null = null;
    if (overId.startsWith(COLUMN_PREFIX)) {
      const status = overId.slice(COLUMN_PREFIX.length);
      if (isKanbanStatus(status)) drop = { kind: "column", status };
    } else {
      const overTask = visible.find((candidate) => candidate.id === overId);
      if (overTask && overTask.id !== task.id) drop = { kind: "task", overTask };
    }
    if (drop === null) return;
    const move = computeKanbanMove(task, drop, columns, tasksIn);
    if (move === null) return;
    if (move.status === "DONE" && task.status !== "DONE") {
      const sprintTasks = tasks.filter((candidate) => candidate.sprintId === task.sprintId);
      const sprint = task.sprintId
        ? { id: task.sprintId, status: task.sprintStatus ?? "STARTED", tasks: sprintTasks }
        : null;
      void confirmDone(task, sprint, () => runMove(task, move.status, move.position));
      return;
    }
    void runMove(task, move.status, move.position);
  };

  if (tasksQuery.data === null)
    return tasksQuery.error ? (
      <AceErrorState error={tasksQuery.error} onRetry={tasksQuery.refresh} />
    ) : (
      <AceLoading>
        <T>Loading tasks…</T>
      </AceLoading>
    );

  const canAdd = product.archivedAt === null;
  const formTarget = (status: KanbanStatus): TaskFormTarget => ({
    mode: gates.canCreateTaskDirectly ? "task" : "request",
    status,
    ...(startedSprints.length === 1 && startedSprints[0] ? { sprintId: startedSprints[0].id } : {}),
  });
  const activeTask = dragging ? tasks.find((task) => task.id === dragging) : undefined;
  const filtered = Boolean(
    search.asQ || search.asPriority || search.asModule || search.asStory || search.asAssignee,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Input
          size="sm"
          type="search"
          className="w-48"
          value={search.asQ ?? ""}
          onChange={(event) => setSearch({ asQ: event.target.value || undefined })}
          placeholder={gt`Search tasks`}
          aria-label={gt`Search tasks`}
        />
        <AceSelect
          ariaLabel={gt`Priority`}
          value={search.asPriority ?? ""}
          options={[
            { value: "", label: gt`All priorities` },
            ...PRIORITIES.map((value) => ({ value, label: priorityLabel(gt, value) })),
          ]}
          onChange={(value) => setSearch({ asPriority: value || undefined })}
        />
        <AceSelect
          ariaLabel={gt`Module`}
          value={search.asModule ?? ""}
          options={[
            { value: "", label: gt`All modules` },
            ...modules.map((module) => ({ value: module.id, label: module.title })),
          ]}
          onChange={(value) => {
            const keepStory =
              !value || stories.find((story) => story.id === search.asStory)?.moduleId === value;
            setSearch({
              asModule: value || undefined,
              ...(keepStory ? {} : { asStory: undefined }),
            });
          }}
        />
        <AceSelect
          ariaLabel={gt`User story`}
          className="max-w-56"
          value={search.asStory ?? ""}
          options={[
            { value: "", label: gt`All stories` },
            ...stories
              .filter((story) => !search.asModule || story.moduleId === search.asModule)
              .map((story) => ({ value: story.id, label: story.label })),
          ]}
          onChange={(value) => setSearch({ asStory: value || undefined })}
        />
        <AceSelect
          ariaLabel={gt`Assignee`}
          value={assigneeFilter[0] ?? ""}
          options={[
            { value: "", label: gt`All assignees` },
            ...members.map((member) => ({ value: member.userId, label: member.name })),
          ]}
          onChange={(value) => setSearch({ asAssignee: value || undefined })}
        />
        {filtered ? (
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() =>
              setSearch({
                asQ: undefined,
                asPriority: undefined,
                asModule: undefined,
                asStory: undefined,
                asAssignee: undefined,
              })
            }
          >
            <XIcon />
            <T>Clear</T>
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Refresh tasks`}
            onClick={refreshTasks}
          >
            <RefreshCwIcon className={cn(tasksQuery.isPending && "animate-spin")} />
          </Button>
          {canAdd ? (
            <Button size="xs" onClick={() => setForm(formTarget("TODO"))}>
              <PlusIcon />
              {gates.canCreateTaskDirectly ? <T>New Task</T> : <T>Request task</T>}
            </Button>
          ) : null}
        </div>
      </div>
      {startedSprints.length > 0 ? (
        <p className="border-b px-4 py-1.5 text-xs text-muted-foreground">
          {startedSprints.map((sprint) => sprint.title).join(" · ")}
        </p>
      ) : null}
      {serverTasks.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">
          <T>No tasks in a started sprint. Start a sprint from the Backlog.</T>
        </p>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={(event) => setDragging(String(event.active.id))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
      >
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
          {columns.map((status) => (
            <KanbanColumn
              key={status}
              status={status}
              tasks={grouped[status]}
              highlighted={highlighted}
              onOpen={openTask}
              onAdd={canAdd ? () => setForm(formTarget(status)) : null}
              addLabel={
                gates.canCreateTaskDirectly
                  ? gt`New task in ${{ column: statusLabel(gt, status) }}`
                  : gt`Request task in ${{ column: statusLabel(gt, status) }}`
              }
            />
          ))}
        </div>
        <DragOverlay>{activeTask ? <TaskCard task={activeTask} overlay /> : null}</DragOverlay>
      </DndContext>
      <AceTaskFormDialog
        target={form}
        stories={stories}
        onClose={() => setForm(null)}
        onCreated={refreshTasks}
      />
      {cascadeDialog}
    </div>
  );
}

function KanbanColumn({
  status,
  tasks,
  highlighted,
  onOpen,
  onAdd,
  addLabel,
}: {
  readonly status: KanbanStatus;
  readonly tasks: ReadonlyArray<AceTask>;
  readonly highlighted: string | null;
  readonly onOpen: (taskId: string) => void;
  readonly onAdd: (() => void) | null;
  readonly addLabel: string;
}) {
  const gt = useGT();
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN_PREFIX}${status}` });
  return (
    <section
      aria-label={statusLabel(gt, status)}
      className={cn(
        "flex w-72 min-w-72 flex-col rounded-lg bg-muted/40",
        isOver && "ring-2 ring-ring/40",
      )}
    >
      <header className="flex items-center gap-2 px-3 py-2 text-xs font-medium">
        <StatusDot status={status} />
        <span>{statusLabel(gt, status)}</span>
        <span className="text-muted-foreground tabular-nums">{tasks.length}</span>
        {onAdd ? (
          <Button
            size="icon-micro"
            variant="ghost-muted"
            className="ml-auto"
            aria-label={addLabel}
            onClick={onAdd}
          >
            <PlusIcon />
          </Button>
        ) : null}
      </header>
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2"
        >
          {tasks.map((task) => (
            <SortableTaskCard
              key={task.id}
              task={task}
              highlighted={highlighted === task.id}
              onOpen={() => onOpen(task.id)}
            />
          ))}
        </div>
      </SortableContext>
    </section>
  );
}

function SortableTaskCard({
  task,
  highlighted,
  onOpen,
}: {
  readonly task: AceTask;
  readonly highlighted: boolean;
  readonly onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });
  return (
    <div
      ref={setNodeRef}
      id={`ace-task-${task.id}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "opacity-40")}
      {...attributes}
      {...listeners}
    >
      <TaskCard task={task} highlighted={highlighted} onOpen={onOpen} />
    </div>
  );
}

function TaskCard({
  task,
  highlighted = false,
  overlay = false,
  onOpen,
}: {
  readonly task: AceTask;
  readonly highlighted?: boolean;
  readonly overlay?: boolean;
  readonly onOpen?: () => void;
}) {
  const { product, members } = useAceProduct();
  const people = peopleFor(task.assigneeIds, members, task.assignees);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full flex-col gap-1.5 rounded-md border bg-background p-2.5 text-left text-sm shadow-xs transition-colors hover:border-foreground/20",
        highlighted && "border-info ring-2 ring-info/30",
        overlay && "rotate-1 shadow-lg",
      )}
    >
      <span className="flex items-center gap-2">
        <span className="font-mono text-2xs text-muted-foreground">
          {taskRef(product.key, task)}
        </span>
        <span className="ml-auto">
          <PriorityText priority={task.priority} />
        </span>
      </span>
      <span className="line-clamp-3 leading-snug">{task.title}</span>
      <span className="flex items-center gap-2">
        {task.userStory ? (
          <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
            {storyRef(product.key, task.userStory.storyNumber)} {task.userStory.title}
          </span>
        ) : (
          <span className="flex-1" />
        )}
        {task.storyPoints !== null ? (
          <span className="text-2xs text-muted-foreground tabular-nums">{task.storyPoints}</span>
        ) : null}
        <AvatarStack people={people} />
      </span>
    </button>
  );
}
