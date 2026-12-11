import type { AceReadOperation, AceWriteOperation } from "@t3tools/contracts";

export type AceMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AceRoute {
  readonly method: AceMethod;
  /** Path under `/api`, with `:name` segments filled from the operation's params. */
  readonly path: string;
  /** Params forwarded as query string; anything else in params is ignored. */
  readonly query?: ReadonlyArray<string>;
  readonly fixedQuery?: Readonly<Record<string, string>>;
}

export const ACE_READ_ROUTES: Readonly<Record<AceReadOperation, AceRoute>> = {
  whoami: { method: "GET", path: "/mcp/whoami" },
  workspaces: { method: "GET", path: "/mcp/workspaces" },
  products: {
    method: "GET",
    path: "/mcp/products",
    query: ["workspaceId"],
    fixedQuery: { limit: "50" },
  },
  "products.mine": { method: "GET", path: "/products/mine", query: ["workspaceId"] },
  "product.resolve": { method: "GET", path: "/products/resolve", query: ["workspaceId", "key"] },
  "product.get": { method: "GET", path: "/products/:productId" },
  "product.myAccess": { method: "GET", path: "/products/:productId/my-access" },
  "product.members": { method: "GET", path: "/products/:productId/members" },
  "product.moduleGantt": {
    method: "GET",
    path: "/products/:productId/overview/module-gantt",
    query: ["year", "quarter"],
  },
  "workspace.members": { method: "GET", path: "/workspaces/:workspaceId/members" },
  "workspace.myAccess": { method: "GET", path: "/workspaces/:workspaceId/my-access" },
  "tasks.statusCounts": { method: "GET", path: "/tasks/status-counts", query: ["productId"] },
  "tasks.activeSprint": {
    method: "GET",
    path: "/tasks",
    query: ["productId"],
    fixedQuery: { inStartedSprint: "true" },
  },
  "task.get": { method: "GET", path: "/tasks/:taskId" },
  "task.activity": { method: "GET", path: "/tasks/:taskId/activity" },
  "task.comments": { method: "GET", path: "/comments", query: ["taskId"] },
  "backlog.sprints": { method: "GET", path: "/backlog", query: ["productId"] },
  "backlog.board": { method: "GET", path: "/backlog/board", query: ["productId"] },
  "backlog.finishedBoard": {
    method: "GET",
    path: "/backlog/board/finished",
    query: ["productId", "startDateFrom", "startDateTo"],
  },
  modules: { method: "GET", path: "/products/:productId/modules", query: ["lean"] },
  documents: {
    method: "GET",
    path: "/documents",
    query: ["productId", "kind", "folderId", "archived"],
    fixedQuery: { contentPreview: "160" },
  },
  "documents.folders": { method: "GET", path: "/documents/folders", query: ["productId"] },
  "document.get": { method: "GET", path: "/documents/:documentId" },
  "document.prdTree": { method: "GET", path: "/documents/:documentId/prd-tree" },
  stories: {
    method: "GET",
    path: "/documents/user-stories",
    query: [
      "productId",
      "offset",
      "limit",
      "moduleLabel",
      "search",
      "status",
      "anchorStoryId",
      "includeModuleLabels",
    ],
  },
  "story.resolve": {
    method: "GET",
    path: "/documents/stories/resolve",
    query: ["productId", "ref"],
  },
  "story.get": { method: "GET", path: "/documents/stories/:storyId" },
  "stories.lov": { method: "GET", path: "/documents/story-lov", query: ["productId"] },
  "stories.boardMeta": { method: "GET", path: "/documents/story-board-meta", query: ["productId"] },
  requests: { method: "GET", path: "/task-requests", query: ["productId"] },
};

export const ACE_WRITE_ROUTES: Readonly<Record<AceWriteOperation, AceRoute>> = {
  "task.move": { method: "POST", path: "/tasks/:taskId/move" },
  "task.create": { method: "POST", path: "/tasks" },
  "task.update": { method: "PATCH", path: "/tasks/:taskId" },
  "task.delete": { method: "DELETE", path: "/tasks/:taskId" },
  "comment.create": { method: "POST", path: "/comments" },
  "backlog.assignTasks": { method: "PUT", path: "/backlog/assign-tasks" },
  "sprint.create": { method: "POST", path: "/backlog" },
  "sprint.update": { method: "PATCH", path: "/backlog/:sprintId" },
  "sprint.delete": { method: "DELETE", path: "/backlog/:sprintId" },
  "request.create": { method: "POST", path: "/task-requests" },
  "request.approve": { method: "POST", path: "/task-requests/:requestId/approve" },
  "request.reject": { method: "POST", path: "/task-requests/:requestId/reject" },
  "request.cancel": { method: "POST", path: "/task-requests/:requestId/cancel" },
  "story.create": { method: "POST", path: "/documents/stories" },
  "story.update": { method: "PATCH", path: "/documents/stories/:storyId" },
  "module.create": { method: "POST", path: "/products/:productId/modules" },
  "module.update": { method: "PATCH", path: "/products/:productId/modules/:moduleId" },
  "module.delete": { method: "DELETE", path: "/products/:productId/modules/:moduleId" },
  "document.create": { method: "POST", path: "/documents" },
  "document.rename": { method: "PATCH", path: "/documents/:documentId" },
  "document.move": { method: "PATCH", path: "/documents/:documentId/move" },
  "document.archive": { method: "PATCH", path: "/documents/:documentId/archive" },
  "document.restore": { method: "PATCH", path: "/documents/:documentId/restore" },
  "folder.create": { method: "POST", path: "/documents/folders" },
  "folder.rename": { method: "PATCH", path: "/documents/folders/:folderId" },
  "folder.delete": { method: "DELETE", path: "/documents/folders/:folderId" },
};

const PATH_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** The request URL for a route, or null when a path id is missing or could escape its segment. */
export function buildAceUrl(
  baseUrl: string,
  route: AceRoute,
  params: Readonly<Record<string, string>>,
): URL | null {
  let missing = false;
  const path = route.path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined || !PATH_ID.test(value) || value === "." || value === "..") {
      missing = true;
      return "_";
    }
    return value;
  });
  if (missing) return null;
  const url = new URL(`${baseUrl.replace(/\/+$/, "")}/api${path}`);
  for (const key of route.query ?? []) {
    const value = params[key];
    if (value !== undefined && value !== "") url.searchParams.set(key, value);
  }
  for (const [key, value] of Object.entries(route.fixedQuery ?? {}))
    url.searchParams.set(key, value);
  return url;
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** ace-api wraps arrays as `{ statusCode, data }` and spreads objects beside `statusCode`. */
export function unwrapAceBody(body: unknown): unknown {
  if (!isRecord(body)) return body;
  if ("data" in body) return body.data;
  const { statusCode: _statusCode, ...rest } = body;
  return rest;
}

const HEAVY_TASK_FIELDS = new Set([
  "description",
  "activityLogs",
  "statusHistory",
  "statusDurations",
  "chargeablePtCompanyIds",
]);

const slimTask = (task: unknown): unknown =>
  isRecord(task)
    ? Object.fromEntries(Object.entries(task).filter(([key]) => !HEAVY_TASK_FIELDS.has(key)))
    : task;

const slimSprint = (sprint: unknown): unknown =>
  isRecord(sprint) && Array.isArray(sprint.tasks)
    ? { ...sprint, tasks: sprint.tasks.map(slimTask) }
    : sprint;

/** Task lists drop descriptions and history: the board never shows them and they dominate size. */
export function slimAceRead(op: AceReadOperation, data: unknown): unknown {
  switch (op) {
    case "tasks.activeSprint":
      return Array.isArray(data) ? data.map(slimTask) : data;
    case "backlog.board":
    case "backlog.finishedBoard":
      if (!isRecord(data)) return data;
      return {
        ...data,
        ...(Array.isArray(data.sprints) ? { sprints: data.sprints.map(slimSprint) } : {}),
        ...(Array.isArray(data.unassignedTasks)
          ? { unassignedTasks: data.unassignedTasks.map(slimTask) }
          : {}),
      };
    default:
      return data;
  }
}

/** ace-api's error message as ace-web's readApiError reads it: string, list, or nested object. */
export function readAceErrorBody(body: unknown): {
  readonly message: string | null;
  readonly incompleteTaskCount: number | null;
} {
  if (!isRecord(body)) return { message: null, incompleteTaskCount: null };
  const raw = body.message;
  if (typeof raw === "string") return { message: raw, incompleteTaskCount: null };
  if (Array.isArray(raw))
    return {
      message: raw.filter((entry) => typeof entry === "string").join("; ") || null,
      incompleteTaskCount: null,
    };
  if (isRecord(raw))
    return {
      message: typeof raw.message === "string" ? raw.message : null,
      incompleteTaskCount:
        typeof raw.incompleteTaskCount === "number" ? raw.incompleteTaskCount : null,
    };
  return { message: null, incompleteTaskCount: null };
}

const PRIVATE_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/;

/** https anywhere; plain http only for loopback and private-network hosts (UAT, local). */
export function validateAceUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && PRIVATE_HOST.test(url.hostname)))
    return null;
  return url.toString().replace(/\/+$/, "");
}
