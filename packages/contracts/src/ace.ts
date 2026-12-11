import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * ACE workspace: the same `/api/*` endpoints ace-web uses, reached through the server with the
 * user's `ace_live_` key. Each operation maps to one fixed method and path on the server, so a
 * client can name an operation and its ids but never an arbitrary URL.
 */

export const ACE_READ_OPERATIONS = [
  "whoami",
  "workspaces",
  "products",
  "products.mine",
  "product.resolve",
  "product.get",
  "product.myAccess",
  "product.members",
  "product.moduleGantt",
  "workspace.members",
  "workspace.myAccess",
  "tasks.statusCounts",
  "tasks.activeSprint",
  "task.get",
  "task.activity",
  "task.comments",
  "backlog.sprints",
  "backlog.board",
  "backlog.finishedBoard",
  "modules",
  "documents",
  "documents.folders",
  "document.get",
  "document.prdTree",
  "stories",
  "story.resolve",
  "story.get",
  "stories.lov",
  "stories.boardMeta",
  "requests",
] as const;
export const AceReadOperation = Schema.Literals(ACE_READ_OPERATIONS);
export type AceReadOperation = typeof AceReadOperation.Type;

export const ACE_WRITE_OPERATIONS = [
  "task.move",
  "task.create",
  "task.update",
  "task.delete",
  "comment.create",
  "backlog.assignTasks",
  "sprint.create",
  "sprint.update",
  "sprint.delete",
  "request.create",
  "request.approve",
  "request.reject",
  "request.cancel",
  "story.create",
  "story.update",
  "module.create",
  "module.update",
  "module.delete",
  "document.create",
  "document.rename",
  "document.move",
  "document.archive",
  "document.restore",
  "folder.create",
  "folder.rename",
  "folder.delete",
] as const;
export const AceWriteOperation = Schema.Literals(ACE_WRITE_OPERATIONS);
export type AceWriteOperation = typeof AceWriteOperation.Type;

const AceParams = Schema.Record(Schema.String, Schema.String.check(Schema.isMaxLength(512)));

export const AceReadInput = Schema.Struct({
  op: AceReadOperation,
  params: AceParams,
});
export type AceReadInput = typeof AceReadInput.Type;

export const AceWriteInput = Schema.Struct({
  op: AceWriteOperation,
  params: AceParams,
  body: Schema.optionalKey(Schema.Unknown),
});
export type AceWriteInput = typeof AceWriteInput.Type;

export const AceStatus = Schema.Struct({
  configured: Schema.Boolean,
  /** Where the credentials come from: saved from the ACE page, or the server's ACE_* environment. */
  source: Schema.Literals(["settings", "env", "none"]),
  baseUrl: Schema.NullOr(Schema.String),
  webUrl: Schema.NullOr(Schema.String),
  keyLastFour: Schema.NullOr(Schema.String),
  gatewayKeyConfigured: Schema.Boolean,
  user: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      email: Schema.NullOr(Schema.String),
    }),
  ),
  error: Schema.NullOr(Schema.String),
});
export type AceStatus = typeof AceStatus.Type;

export const AceSetConfigInput = Schema.Struct({
  baseUrl: TrimmedNonEmptyString.check(Schema.isMaxLength(2_048)),
  webUrl: Schema.optionalKey(Schema.NullOr(Schema.String.check(Schema.isMaxLength(2_048)))),
  /** Omitted keeps the saved key. */
  apiKey: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  /** Omitted keeps the saved key; null removes it. */
  gatewayApiKey: Schema.optionalKey(
    Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  ),
});
export type AceSetConfigInput = typeof AceSetConfigInput.Type;

export class AceRequestError extends Schema.TaggedError<AceRequestError>()("AceRequestError", {
  reason: Schema.Literals([
    "not-configured",
    "invalid-config",
    "invalid-request",
    "unauthorized",
    "forbidden",
    "not-found",
    "rejected",
    "bad-gateway",
    "upstream",
    "network",
  ]),
  /** HTTP status from ace-api, when it answered. */
  status: Schema.NullOr(Schema.Int),
  /** ace-api's own message (English), kept as ace-web's readApiError shows it. */
  detail: Schema.String,
  /** Sent by ace-api when a sprint cannot finish with unfinished tasks. */
  incompleteTaskCount: Schema.optionalKey(Schema.Int),
}) {
  override get message(): string {
    return this.detail;
  }
}
