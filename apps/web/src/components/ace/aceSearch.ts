export const ACE_TABS = [
  "overview",
  "docs",
  "modules",
  "user-stories",
  "backlog",
  "active-sprints",
  "requests",
] as const;
export type AceTab = (typeof ACE_TABS)[number];

/** URL state; filter names match ace-web's so shared links behave the same. */
export interface AceSearch {
  readonly ws?: string | undefined;
  readonly product?: string | undefined;
  readonly tab?: AceTab | undefined;
  readonly task?: string | undefined;
  readonly story?: string | undefined;
  readonly module?: string | undefined;
  readonly asQ?: string | undefined;
  readonly asPriority?: string | undefined;
  readonly asModule?: string | undefined;
  readonly asStory?: string | undefined;
  readonly asAssignee?: string | undefined;
  readonly q?: string | undefined;
  readonly assignee?: string | undefined;
  readonly showFinished?: string | undefined;
  readonly finishedFrom?: string | undefined;
  readonly finishedTo?: string | undefined;
}

const STRING_KEYS = [
  "ws",
  "product",
  "task",
  "story",
  "module",
  "asQ",
  "asPriority",
  "asModule",
  "asStory",
  "asAssignee",
  "q",
  "assignee",
  "showFinished",
  "finishedFrom",
  "finishedTo",
] as const;

export function validateAceSearch(raw: Record<string, unknown>): AceSearch {
  const search: Record<string, string | undefined> = {};
  for (const key of STRING_KEYS) {
    const value = raw[key];
    search[key] =
      typeof value === "string" && value.trim() !== "" ? value.slice(0, 200) : undefined;
  }
  const tab = ACE_TABS.find((candidate) => candidate === raw.tab);
  return { ...search, tab };
}
