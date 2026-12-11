/**
 * ACE data as the board reads it. ace-api answers with loosely typed JSON, so every reader here is
 * tolerant: unknown fields are dropped, missing optional ones become null. The pure board rules
 * (column order, kanban drop position, backlog moves, the Done cascade, permission gating) follow
 * ace-web master so both clients behave the same.
 */

type Json = Record<string, unknown>;

export const asRecord = (value: unknown): Json | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
export const asArray = (value: unknown): ReadonlyArray<unknown> =>
  Array.isArray(value) ? value : [];
const str = (value: unknown): string | null =>
  typeof value === "string" && value !== ""
    ? value
    : typeof value === "number"
      ? String(value)
      : null;
const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};
const strings = (value: unknown): string[] =>
  asArray(value).flatMap((entry) => {
    const text = str(entry);
    return text === null ? [] : [text];
  });
const list = <A>(value: unknown, read: (raw: unknown) => A | null): A[] =>
  asArray(value).flatMap((raw) => {
    const item = read(raw);
    return item === null ? [] : [item];
  });

export const KANBAN_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;
export type KanbanStatus = (typeof KANBAN_STATUSES)[number];
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TASK_TYPES = [
  "DEVELOPMENT",
  "TESTING",
  "BUG_FIX",
  "BUG_FIX_PROD",
  "PEN_TEST",
  "DEPLOYMENT",
  "SUPPORT",
  "LEARNING",
  "DOCUMENTATION",
] as const;

export const isKanbanStatus = (value: string): value is KanbanStatus =>
  (KANBAN_STATUSES as ReadonlyArray<string>).includes(value);

/** `workflowConfig.statusOrder` when it is exactly the four board statuses, else the default. */
export function resolveStatusOrder(
  order: ReadonlyArray<string> | null | undefined,
): KanbanStatus[] {
  if (
    order &&
    order.length === KANBAN_STATUSES.length &&
    new Set(order).size === order.length &&
    order.every(isKanbanStatus)
  )
    return [...order] as KanbanStatus[];
  return [...KANBAN_STATUSES];
}

export interface AceAssignee {
  readonly id: string;
  readonly name: string;
  readonly avatarUrl: string | null;
}
const readAssignee = (raw: unknown): AceAssignee | null => {
  const record = asRecord(raw);
  const id = record && (str(record.id) ?? str(record.userId));
  if (!record || !id) return null;
  return { id, name: str(record.name) ?? id, avatarUrl: str(record.avatarUrl) };
};

export interface AceTask {
  readonly id: string;
  readonly number: number | null;
  readonly title: string;
  readonly status: string;
  readonly type: string | null;
  readonly priority: string | null;
  readonly position: number;
  readonly userStoryId: string | null;
  readonly assigneeIds: string[];
  readonly assignees: AceAssignee[];
  readonly storyPoints: number | null;
  readonly complexityPoints: number | null;
  readonly dueDate: string | null;
  readonly sprintId: string | null;
  readonly sprintStatus: string | null;
  readonly userStory: { readonly storyNumber: number | null; readonly title: string | null } | null;
  readonly updatedAt: string | null;
}

export function readTask(raw: unknown): AceTask | null {
  const record = asRecord(raw);
  const id = record && str(record.id);
  if (!record || !id) return null;
  const assignees = list(record.assignees, readAssignee);
  const story = asRecord(record.userStory);
  return {
    id,
    number: num(record.number),
    title: str(record.title) ?? id,
    status: str(record.status) ?? "TODO",
    type: str(record.type),
    priority: str(record.priority),
    position: num(record.position) ?? 0,
    userStoryId: str(record.userStoryId),
    assigneeIds: [...new Set([...strings(record.assigneeIds), ...assignees.map((a) => a.id)])],
    assignees,
    storyPoints: num(record.storyPoints),
    complexityPoints: num(record.complexityPoints),
    dueDate: str(record.dueDate),
    sprintId: str(record.sprintId),
    sprintStatus: str(record.sprintStatus),
    userStory: story
      ? { storyNumber: num(story.storyNumber), title: str(story.title) ?? str(story.narrative) }
      : null,
    updatedAt: str(record.updatedAt),
  };
}
export const readTasks = (value: unknown) => list(value, readTask);

export interface AceTaskDetail extends AceTask {
  readonly description: string | null;
  readonly createdAt: string | null;
  readonly creatorName: string | null;
  readonly ticketNumbers: string[];
  readonly activity: AceActivity[];
}

export interface AceActivity {
  readonly id: string;
  readonly text: string;
  readonly actor: string | null;
  readonly createdAt: string | null;
}
const readActivity = (raw: unknown): AceActivity | null => {
  const record = asRecord(raw);
  if (!record) return null;
  const meta = asRecord(record.meta);
  const action = str(record.action) ?? str(record.type) ?? "";
  const change =
    meta && (str(meta.oldValue) !== null || str(meta.newValue) !== null)
      ? `${str(meta.field) ?? ""} ${str(meta.oldValue) ?? "-"} → ${str(meta.newValue) ?? "-"}`.trim()
      : "";
  const text = str(record.message) ?? str(record.description) ?? [action, change].join(" ").trim();
  if (!text) return null;
  return {
    id: str(record.id) ?? `${action}-${str(record.createdAt) ?? ""}`,
    text,
    actor:
      str(record.actorName) ??
      str(asRecord(record.actor)?.name) ??
      str(asRecord(record.user)?.name) ??
      str(record.userName),
    createdAt: str(record.createdAt),
  };
};

export function readTaskDetail(raw: unknown): AceTaskDetail | null {
  const task = readTask(raw);
  const record = asRecord(raw);
  if (!task || !record) return null;
  return {
    ...task,
    description: str(record.description),
    createdAt: str(record.createdAt),
    creatorName: str(asRecord(record.creator)?.name),
    ticketNumbers: strings(record.ticketNumbers),
    activity: list(record.activityLogs, readActivity),
  };
}

export interface AceComment {
  readonly id: string;
  readonly body: string;
  readonly author: string | null;
  readonly createdAt: string | null;
}
export const readComments = (value: unknown) =>
  list(value, (raw): AceComment | null => {
    const record = asRecord(raw);
    const id = record && str(record.id);
    if (!record || !id) return null;
    return {
      id,
      body: str(record.body) ?? "",
      author:
        str(asRecord(record.author)?.name) ??
        str(asRecord(record.user)?.name) ??
        str(record.authorName),
      createdAt: str(record.createdAt),
    };
  });

export interface AceWorkspace {
  readonly id: string;
  readonly name: string;
}
export const readWorkspaces = (value: unknown) =>
  list(value, (raw): AceWorkspace | null => {
    const record = asRecord(raw);
    const id = record && str(record.id);
    return record && id ? { id, name: str(record.name) ?? id } : null;
  });

export interface AceProduct {
  readonly id: string;
  readonly workspaceId: string | null;
  readonly key: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly overview: string | null;
  readonly techStack: string | null;
  readonly color: string | null;
  readonly logoUrl: string | null;
  readonly archivedAt: string | null;
  readonly statusOrder: string[] | null;
  readonly productManagerUserIds: string[];
  readonly isProtected: boolean;
  readonly canAccess: boolean;
  readonly myRole: string | null;
  readonly starred: boolean;
}
export function readProduct(raw: unknown): AceProduct | null {
  const record = asRecord(raw);
  const id = record && str(record.id);
  if (!record || !id) return null;
  const workflow = asRecord(record.workflowConfig);
  return {
    id,
    workspaceId: str(record.workspaceId),
    key: str(record.key),
    name: str(record.name) ?? id,
    description: str(record.description),
    overview: str(record.overview),
    techStack: str(record.techStack),
    color: str(record.color),
    logoUrl: str(record.logoUrl),
    archivedAt: str(record.archivedAt),
    statusOrder: workflow ? strings(workflow.statusOrder) : null,
    productManagerUserIds: strings(record.productManagerUserIds),
    isProtected: record.isProtected === true,
    canAccess: record.canAccess !== false,
    myRole: str(record.myRole),
    starred: record.starred === true || record.isStarred === true || record.favorite === true,
  };
}
export const readProducts = (value: unknown) => list(value, readProduct);

const STARRED_KEYS = ["starred", "starredProducts", "favorites", "favoriteProducts"] as const;

const starredEntryId = (raw: unknown): string | null => {
  const record = asRecord(raw);
  if (!record) return str(raw);
  return str(record.productId) ?? str(asRecord(record.product)?.id) ?? str(record.id);
};

/**
 * Product ids the signed-in user starred, from ace-web's `/products/mine`. Accepts either a
 * `{ starred: [...] }` envelope or a flat list whose entries carry a starred flag; null when the
 * response says nothing about stars.
 */
export function readStarredProductIds(raw: unknown): ReadonlySet<string> | null {
  const record = asRecord(raw);
  const key = record
    ? STARRED_KEYS.find((candidate) => Array.isArray(record[candidate]))
    : undefined;
  if (record && key) return new Set(list(record[key], starredEntryId));
  const entries = asArray(record ? (record.products ?? record.items) : raw);
  const flagged = entries.filter((entry) => {
    const item = asRecord(entry);
    return (
      item !== null &&
      (item.starred === true ||
        item.isStarred === true ||
        item.favorite === true ||
        str(item.starredAt) !== null)
    );
  });
  const anyFlag = entries.some((entry) => {
    const item = asRecord(entry);
    return item !== null && ("starred" in item || "isStarred" in item || "starredAt" in item);
  });
  return anyFlag ? new Set(list(flagged, starredEntryId)) : null;
}

export const markStarred = (
  products: ReadonlyArray<AceProduct>,
  starredIds: ReadonlySet<string> | null,
): AceProduct[] =>
  products.map((product) =>
    starredIds?.has(product.id) && !product.starred ? { ...product, starred: true } : product,
  );

/** Hidden: archived. Starred first (when ace-api reports it), then managed, then by name. */
export function sidebarProducts(products: ReadonlyArray<AceProduct>): AceProduct[] {
  const rank = (product: AceProduct) =>
    product.starred ? 0 : product.myRole === "MANAGER" ? 1 : 2;
  return products
    .filter((product) => product.archivedAt === null)
    .toSorted((left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name));
}

export interface AceMyAccess {
  readonly role: "OWNER" | "MANAGER" | "MEMBER" | null;
  readonly teamCount: number;
  readonly isAssignedProductManager: boolean;
  readonly canCreateTaskDirectly: boolean;
}
export function readMyAccess(raw: unknown): AceMyAccess {
  const record = asRecord(raw) ?? {};
  const role = str(record.role);
  return {
    role: role === "OWNER" || role === "MANAGER" || role === "MEMBER" ? role : null,
    teamCount: num(record.teamCount) ?? 0,
    isAssignedProductManager: record.isAssignedProductManager === true,
    canCreateTaskDirectly: record.canCreateTaskDirectly === true,
  };
}

export interface AceMember {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  readonly avatarUrl: string | null;
  readonly role: string | null;
}
export const readMembers = (value: unknown) =>
  list(value, (raw): AceMember | null => {
    const record = asRecord(raw);
    if (!record) return null;
    const user = asRecord(record.user) ?? record;
    const userId = str(record.userId) ?? str(user.id);
    if (!userId) return null;
    return {
      userId,
      name: str(user.name) ?? str(user.email) ?? userId,
      email: str(user.email),
      avatarUrl: str(user.avatarUrl),
      role: str(record.role),
    };
  });

export interface AceSprint {
  readonly id: string;
  readonly title: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly status: "NOT_STARTED" | "STARTED" | "FINISHED" | string;
  readonly finishedAt: string | null;
  readonly finishedByName: string | null;
  readonly tasks: AceTask[];
}
export function readSprint(raw: unknown): AceSprint | null {
  const record = asRecord(raw);
  const id = record && str(record.id);
  if (!record || !id) return null;
  return {
    id,
    title: str(record.title) ?? id,
    startDate: str(record.startDate),
    endDate: str(record.endDate),
    status: str(record.status) ?? "NOT_STARTED",
    finishedAt: str(record.finishedAt),
    finishedByName: str(record.finishedByName),
    tasks: readTasks(record.tasks),
  };
}
export const readSprints = (value: unknown) => list(value, readSprint);

export interface AceSprintBoard {
  readonly sprints: AceSprint[];
  readonly unassignedTasks: AceTask[];
}
export function readSprintBoard(raw: unknown): AceSprintBoard {
  const record = asRecord(raw) ?? {};
  return {
    sprints: readSprints(record.sprints),
    unassignedTasks: readTasks(record.unassignedTasks),
  };
}

export interface AceModule {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly version: string | null;
  readonly planStartDate: string | null;
  readonly planEndDate: string | null;
  readonly moduleSpecDocumentId: string | null;
  readonly createdAt: string | null;
}
export const readModules = (value: unknown) =>
  list(value, (raw): AceModule | null => {
    const record = asRecord(raw);
    const id = record && str(record.id);
    if (!record || !id) return null;
    return {
      id,
      title: str(record.title) ?? id,
      description: str(record.description),
      version: str(record.version),
      planStartDate: str(record.planStartDate),
      planEndDate: str(record.planEndDate),
      moduleSpecDocumentId: str(record.moduleSpecDocumentId),
      createdAt: str(record.createdAt),
    };
  });

export interface AceDocument {
  readonly id: string;
  readonly title: string;
  readonly kind: string | null;
  readonly content: string | null;
  readonly version: string | null;
  readonly folderId: string | null;
  readonly archivedAt: string | null;
  readonly author: string | null;
  readonly updatedAt: string | null;
}
export function readDocument(raw: unknown): AceDocument | null {
  const record = asRecord(raw);
  const id = record && str(record.id);
  if (!record || !id) return null;
  return {
    id,
    title: str(record.title) ?? id,
    kind: str(record.kind),
    content: str(record.content),
    version: str(record.version),
    folderId: str(record.folderId),
    archivedAt: str(record.archivedAt),
    author: str(asRecord(record.author)?.name),
    updatedAt: str(record.updatedAt) ?? str(record.createdAt),
  };
}
export const readDocuments = (value: unknown) => list(value, readDocument);

export interface AceFolder {
  readonly id: string;
  readonly name: string;
  readonly documentCount: number | null;
}
export const readFolders = (value: unknown) =>
  list(value, (raw): AceFolder | null => {
    const record = asRecord(raw);
    const id = record && str(record.id);
    return record && id
      ? { id, name: str(record.name) ?? id, documentCount: num(record.documentCount) }
      : null;
  });

export interface AceStory {
  readonly id: string;
  readonly storyNumber: number | null;
  readonly title: string | null;
  readonly narrative: string;
  readonly successCriteria: string | null;
  readonly status: string | null;
  readonly productModuleId: string | null;
  readonly assigneeUserIds: string[];
  readonly tasks: AceTask[];
}
export function readStory(raw: unknown): AceStory | null {
  const record = asRecord(raw);
  const id = record && str(record.id);
  if (!record || !id) return null;
  return {
    id,
    storyNumber: num(record.storyNumber),
    title: str(record.title),
    narrative: str(record.narrative) ?? "",
    successCriteria: str(record.successCriteria),
    status: str(record.status),
    productModuleId: str(record.productModuleId),
    assigneeUserIds: strings(record.assigneeUserIds),
    tasks: readTasks(record.tasks),
  };
}

export interface AceStoryPage {
  readonly items: Array<{ readonly story: AceStory; readonly moduleLabel: string | null }>;
  readonly total: number;
  readonly hasMore: boolean;
  readonly moduleLabels: string[];
}
export function readStoryPage(raw: unknown): AceStoryPage {
  const record = asRecord(raw) ?? {};
  return {
    items: list(record.items, (entry) => {
      const item = asRecord(entry);
      const story = item && readStory(item.story);
      return story ? { story, moduleLabel: str(item.moduleLabel) } : null;
    }),
    total: num(record.total) ?? 0,
    hasMore: record.hasMore === true,
    moduleLabels: strings(record.moduleLabels),
  };
}

export interface AceStoryOption {
  readonly id: string;
  readonly label: string;
  readonly moduleId: string | null;
}
export const readStoryLov = (value: unknown) =>
  list(value, (raw): AceStoryOption | null => {
    const record = asRecord(raw);
    const id = record && (str(record.id) ?? str(record.storyId));
    if (!record || !id) return null;
    const number = num(record.storyNumber);
    const title = str(record.title) ?? str(record.narrative) ?? "";
    return {
      id,
      label: number === null ? title : `S-${number} ${title}`.trim(),
      moduleId: str(record.productModuleId) ?? str(record.moduleId),
    };
  });

export interface AceTaskRequest {
  readonly id: string;
  readonly number: number | null;
  readonly requesterId: string;
  readonly title: string;
  readonly description: string | null;
  readonly justification: string;
  readonly status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | string;
  readonly reviewerId: string | null;
  readonly reviewerNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdTaskNumber: number | null;
  readonly priority: string | null;
  readonly type: string | null;
  readonly dueDate: string | null;
  readonly proposedAssigneeIds: string[];
  readonly complexityPoints: number | null;
  readonly storyPoints: number | null;
  readonly createdAt: string | null;
}
export const readTaskRequests = (value: unknown) =>
  list(value, (raw): AceTaskRequest | null => {
    const record = asRecord(raw);
    const id = record && str(record.id);
    if (!record || !id) return null;
    return {
      id,
      number: num(record.number),
      requesterId: str(record.requesterId) ?? "",
      title: str(record.title) ?? id,
      description: str(record.description),
      justification: str(record.justification) ?? "",
      status: str(record.status) ?? "PENDING",
      reviewerId: str(record.reviewerId),
      reviewerNote: str(record.reviewerNote),
      reviewedAt: str(record.reviewedAt),
      createdTaskNumber: num(record.createdTaskNumber),
      priority: str(record.priority),
      type: str(record.type),
      dueDate: str(record.dueDate),
      proposedAssigneeIds: strings(record.proposedAssigneeIds),
      complexityPoints: num(record.complexityPoints),
      storyPoints: num(record.storyPoints),
      createdAt: str(record.createdAt),
    };
  });

export function readStatusCounts(raw: unknown): Record<string, number> {
  const record = asRecord(raw) ?? {};
  const counts: Record<string, number> = {};
  for (const status of KANBAN_STATUSES) counts[status] = num(record[status]) ?? 0;
  return counts;
}

export interface AceGantt {
  readonly quarterStart: string | null;
  readonly quarterEnd: string | null;
  readonly modules: Array<{
    readonly moduleId: string;
    readonly moduleTitle: string;
    readonly startDate: string | null;
    readonly endDate: string | null;
    readonly totalTasks: number;
    readonly doneTasks: number;
    readonly userStories: Array<{
      readonly userStoryId: string;
      readonly storyNumber: number | null;
      readonly title: string | null;
      readonly status: string | null;
      readonly totalTasks: number;
      readonly doneTasks: number;
      readonly assignees: AceAssignee[];
    }>;
  }>;
}
export function readGantt(raw: unknown): AceGantt {
  const record = asRecord(raw) ?? {};
  return {
    quarterStart: str(record.quarterStart),
    quarterEnd: str(record.quarterEnd),
    modules: list(record.modules, (entry) => {
      const module = asRecord(entry);
      const moduleId = module && str(module.moduleId);
      if (!module || !moduleId) return null;
      return {
        moduleId,
        moduleTitle: str(module.moduleTitle) ?? moduleId,
        startDate: str(module.startDate),
        endDate: str(module.endDate),
        totalTasks: num(module.totalTasks) ?? 0,
        doneTasks: num(module.doneTasks) ?? 0,
        userStories: list(module.userStories, (storyRaw) => {
          const story = asRecord(storyRaw);
          const userStoryId = story && str(story.userStoryId);
          if (!story || !userStoryId) return null;
          return {
            userStoryId,
            storyNumber: num(story.storyNumber),
            title: str(story.title),
            status: str(story.status),
            totalTasks: num(story.totalTasks) ?? 0,
            doneTasks: num(story.doneTasks) ?? 0,
            assignees: list(story.assignees, readAssignee),
          };
        }),
      };
    }),
  };
}

// ── Refs ────────────────────────────────────────────────────────────────────────────

export const taskRef = (key: string | null, task: Pick<AceTask, "number" | "id">) =>
  task.number === null ? task.id.slice(0, 8) : `${key ?? "T"}-T-${task.number}`;
export const storyRef = (key: string | null, number: number | null) =>
  number === null ? null : `${key ?? "S"}-S-${number}`;
export const requestRef = (key: string | null, number: number | null) =>
  number === null ? null : `${key ?? "TR"}-TR-${number}`;

/** Tasks per board column, sorted by position; a status outside the columns goes to the to-do column. */
export function groupKanban(
  tasks: ReadonlyArray<AceTask>,
  columns: ReadonlyArray<KanbanStatus>,
): Record<KanbanStatus, AceTask[]> {
  const grouped = Object.fromEntries(
    KANBAN_STATUSES.map((status) => [status, [] as AceTask[]]),
  ) as Record<KanbanStatus, AceTask[]>;
  for (const task of tasks) {
    const status =
      isKanbanStatus(task.status) && columns.includes(task.status) ? task.status : "TODO";
    grouped[status].push(task);
  }
  for (const status of KANBAN_STATUSES) grouped[status].sort((a, b) => a.position - b.position);
  return grouped;
}

export type KanbanDrop =
  | { readonly kind: "task"; readonly overTask: AceTask }
  | { readonly kind: "column"; readonly status: KanbanStatus };

/** ace-web's KanbanBoard.handleDragEnd: before the card dropped on, or at the column's end. */
export function computeKanbanMove(
  task: AceTask,
  drop: KanbanDrop,
  columns: ReadonlyArray<KanbanStatus>,
  tasksIn: (status: KanbanStatus) => ReadonlyArray<AceTask>,
): { readonly status: KanbanStatus; readonly position: number } | null {
  let targetStatus: KanbanStatus;
  let targetPosition: number;
  if (drop.kind === "task") {
    const overStatus = drop.overTask.status;
    targetStatus = isKanbanStatus(overStatus) && columns.includes(overStatus) ? overStatus : "TODO";
    const column = tasksIn(targetStatus);
    const overIndex = column.findIndex((candidate) => candidate.id === drop.overTask.id);
    const previous = overIndex > 0 ? column[overIndex - 1] : undefined;
    const next = overIndex >= 0 ? column[overIndex] : undefined;
    if (previous && next) targetPosition = (previous.position + next.position) / 2;
    else if (!previous) targetPosition = (next?.position ?? 0) - 500;
    else targetPosition = previous.position + 500;
  } else {
    targetStatus = drop.status;
    const column = tasksIn(targetStatus);
    const last = column.at(-1);
    targetPosition = last ? last.position + 1000 : 1000;
  }
  if (!columns.includes(targetStatus)) return null;
  if (task.status === targetStatus && Math.abs(task.position - targetPosition) < 1) return null;
  return { status: targetStatus, position: Math.max(0, Math.round(targetPosition)) };
}

// ── Backlog ─────────────────────────────────────────────────────────────────────────

export const UNASSIGNED_DROP_ID = "sprint-drop-unassigned";
export const sprintDropId = (sprintId: string) => `sprint-drop-${sprintId}`;
export const NOT_IN_STORY = "__not_in_story__";

export const sprintIdFromDropId = (dropId: string): string | null =>
  dropId === UNASSIGNED_DROP_ID ? null : dropId.replace(/^sprint-drop-/, "");

/** Every task moved by a drag: the selection when the dragged row is in it, else that row. */
export function resolveDragTaskIds(taskId: string, selected: ReadonlySet<string>): string[] {
  return selected.has(taskId) ? [...selected] : [taskId];
}

/** Optimistic backlog: the tasks leave every section and join the end of the target one. */
export function moveTasksOnSprintBoard(
  board: AceSprintBoard,
  taskIds: ReadonlyArray<string>,
  sprintId: string | null,
): AceSprintBoard {
  const ids = new Set(taskIds);
  const moved: AceTask[] = [];
  const keep = (tasks: ReadonlyArray<AceTask>) =>
    tasks.filter((task) => {
      if (!ids.has(task.id)) return true;
      moved.push({ ...task, sprintId });
      return false;
    });
  const sprints = board.sprints.map((sprint) => ({ ...sprint, tasks: keep(sprint.tasks) }));
  const unassignedTasks = keep(board.unassignedTasks);
  if (sprintId === null) return { sprints, unassignedTasks: [...unassignedTasks, ...moved] };
  return {
    unassignedTasks,
    sprints: sprints.map((sprint) =>
      sprint.id === sprintId ? { ...sprint, tasks: [...sprint.tasks, ...moved] } : sprint,
    ),
  };
}

/** Tasks of one backlog section grouped by user story, story-less tasks last. */
export function groupTasksByStory(tasks: ReadonlyArray<AceTask>): Array<{
  readonly key: string;
  readonly tasks: AceTask[];
  readonly story: AceTask["userStory"];
}> {
  const groups = new Map<string, { key: string; tasks: AceTask[]; story: AceTask["userStory"] }>();
  for (const task of tasks) {
    const key = task.userStoryId ?? NOT_IN_STORY;
    const group = groups.get(key) ?? { key, tasks: [], story: task.userStory };
    group.tasks.push(task);
    groups.set(key, group);
  }
  return [...groups.values()].toSorted(
    (left, right) => Number(left.key === NOT_IN_STORY) - Number(right.key === NOT_IN_STORY),
  );
}

export type SprintDue = "overdue" | "soon" | null;
export function sprintDue(sprint: AceSprint, today: string): SprintDue {
  if (sprint.status === "FINISHED" || !sprint.endDate) return null;
  const end = sprint.endDate.slice(0, 10);
  if (end < today) return "overdue";
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return end <= tomorrow.toISOString().slice(0, 10) ? "soon" : null;
}

// ── Done cascade ───────────────────────────────────────────────────────────────────

export interface DoneCascade {
  readonly story: { readonly id: string } | null;
  readonly sprint: { readonly id: string } | null;
}
/**
 * A story or sprint is offered for closing when this task is the last one not Done in it
 * (src/lib/taskDoneCascade.ts in ace-web).
 */
export function evaluateTaskDoneCascade(
  task: Pick<AceTask, "id" | "userStoryId" | "sprintId">,
  story: {
    readonly status: string | null;
    readonly tasks: ReadonlyArray<Pick<AceTask, "id" | "status">>;
  } | null,
  sprint: {
    readonly id: string;
    readonly status: string;
    readonly tasks: ReadonlyArray<Pick<AceTask, "id" | "status">>;
  } | null,
): DoneCascade {
  const allDoneAfter = (tasks: ReadonlyArray<Pick<AceTask, "id" | "status">>) =>
    tasks.every((candidate) => candidate.id === task.id || candidate.status === "DONE");
  return {
    story:
      task.userStoryId && story && story.status !== "DONE" && allDoneAfter(story.tasks)
        ? { id: task.userStoryId }
        : null,
    sprint:
      sprint && sprint.status !== "FINISHED" && allDoneAfter(sprint.tasks)
        ? { id: sprint.id }
        : null,
  };
}

// ── Gating (04-permissions.md) ─────────────────────────────────────────────────────

export interface AceGates {
  readonly isWsAdmin: boolean;
  readonly isOwnerOrManager: boolean;
  readonly canManage: boolean;
  readonly canCreateTaskDirectly: boolean;
  readonly canUseInlineAdd: boolean;
  readonly canAddUserStory: boolean;
  readonly isProductReviewer: boolean;
}
export function computeGates(access: AceMyAccess, workspaceRole: string | null): AceGates {
  const isWsAdmin = workspaceRole === "ADMIN";
  const isOwnerOrManager = access.role === "OWNER" || access.role === "MANAGER";
  const canManage = isWsAdmin || (access.teamCount > 0 && isOwnerOrManager);
  return {
    isWsAdmin,
    isOwnerOrManager,
    canManage,
    canCreateTaskDirectly: access.canCreateTaskDirectly,
    canUseInlineAdd: canManage || access.canCreateTaskDirectly,
    canAddUserStory: isOwnerOrManager || access.isAssignedProductManager,
    isProductReviewer: isOwnerOrManager || isWsAdmin,
  };
}

export const canReviewRequest = (gates: AceGates, request: AceTaskRequest, me: string | null) =>
  gates.isProductReviewer && request.status === "PENDING" && request.requesterId !== me;
export const canCancelRequest = (request: AceTaskRequest, me: string | null) =>
  request.status === "PENDING" && me !== null && request.requesterId === me;
export const canChangeSprintStatus = (gates: AceGates, sprint: AceSprint) =>
  sprint.status !== "FINISHED" || gates.isWsAdmin;

/** Workspace role from the members list or my-access answer. */
export function readWorkspaceRole(myAccess: unknown): string | null {
  return str(asRecord(myAccess)?.role);
}

/** A rich-text or markdown description shown as plain text. */
export function plainText(value: string | null, max = 4_000): string | null {
  if (!value) return null;
  let text = value;
  const trimmed = value.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parts: string[] = [];
      const walk = (node: unknown) => {
        const record = asRecord(node);
        if (!record) return asArray(node).forEach(walk);
        if (typeof record.text === "string") parts.push(record.text);
        asArray(record.content).forEach(walk);
        if (record.type === "paragraph" || record.type === "heading") parts.push("\n");
      };
      walk(JSON.parse(trimmed));
      text = parts.join("");
    } catch {}
  }
  text = text
    .replace(/<(br|\/p|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
