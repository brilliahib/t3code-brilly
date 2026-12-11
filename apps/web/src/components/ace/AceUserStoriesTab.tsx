import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CopyIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { Textarea } from "../ui/textarea";
import {
  KANBAN_STATUSES,
  readDocuments,
  readModules,
  readStory,
  readStoryPage,
  storyRef,
  taskRef,
  type AceStory,
} from "./aceModel";
import type { AceSearch } from "./aceSearch";
import {
  aceToast,
  AceEmpty,
  AceErrorState,
  AceLoading,
  AceSelect,
  AvatarStack,
  peopleFor,
  readApiError,
  StatusDot,
  statusLabel,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

const PAGE_SIZE = 10;

export function AceUserStoriesTab() {
  const gt = useGT();
  const { environmentId, product, gates } = useAceProduct();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const docs = useAceRead(environmentId, "documents", {
    productId: product.id,
    kind: "PRD,ModuleSpec",
  });
  const [moduleLabel, setModuleLabel] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState(1);
  const [creating, setCreating] = useState(false);
  const [generation, setGeneration] = useState(0);
  const filters = { moduleLabel, status, search: query.trim() };
  const firstPage = useAceRead(environmentId, "stories", storyParams(product.id, 0, filters));
  const moduleLabels = readStoryPage(firstPage.data).moduleLabels;
  const openStory = (storyId: string | undefined) =>
    void navigate({ search: (previous) => ({ ...previous, story: storyId }) });

  if (docs.data === null)
    return docs.error ? (
      <AceErrorState error={docs.error} onRetry={docs.refresh} />
    ) : (
      <AceLoading>
        <T>Loading user stories…</T>
      </AceLoading>
    );
  if (readDocuments(docs.data).length === 0)
    return (
      <AceEmpty>
        <T>No PRD or ModuleSpec yet</T>
      </AceEmpty>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Input
          size="sm"
          type="search"
          className="w-64"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPages(1);
          }}
          placeholder={gt`Search by code, title, or narrative…`}
          aria-label={gt`Search user stories`}
        />
        <AceSelect
          ariaLabel={gt`Module`}
          value={moduleLabel}
          options={[
            { value: "", label: gt`All modules` },
            ...moduleLabels.map((label) => ({ value: label, label })),
          ]}
          onChange={(value) => {
            setModuleLabel(value);
            setPages(1);
          }}
        />
        <AceSelect
          ariaLabel={gt`Status`}
          value={status}
          options={[
            { value: "", label: gt`All statuses` },
            ...KANBAN_STATUSES.map((value) => ({ value, label: statusLabel(gt, value) })),
          ]}
          onChange={(value) => {
            setStatus(value);
            setPages(1);
          }}
        />
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Refresh user stories`}
            onClick={() => {
              firstPage.refresh();
              setGeneration((value) => value + 1);
            }}
          >
            <RefreshCwIcon />
          </Button>
          <Button
            size="xs"
            onClick={() =>
              gates.canAddUserStory
                ? setCreating(true)
                : aceToast.error(gt`Only product owners and managers can add user stories.`)
            }
          >
            <PlusIcon />
            <T>Add user story</T>
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {Array.from({ length: pages }, (_, index) => (
          <StoryPageRows
            key={`${index}:${generation}`}
            offset={index * PAGE_SIZE}
            filters={filters}
            last={index === pages - 1}
            onMore={() => setPages((count) => count + 1)}
            onOpen={openStory}
          />
        ))}
      </div>
      {creating ? (
        <CreateStoryDialog
          onClose={() => setCreating(false)}
          onCreated={() => {
            firstPage.refresh();
            setGeneration((value) => value + 1);
          }}
        />
      ) : null}
      {search.story ? (
        <StorySheet storyId={search.story} onClose={() => openStory(undefined)} />
      ) : null}
    </div>
  );
}

interface StoryFilters {
  readonly moduleLabel: string;
  readonly status: string;
  readonly search: string;
}

function storyParams(productId: string, offset: number, filters: StoryFilters) {
  return {
    productId,
    offset: String(offset),
    limit: String(PAGE_SIZE),
    includeModuleLabels: "true",
    ...(filters.moduleLabel ? { moduleLabel: filters.moduleLabel } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.search ? { search: filters.search } : {}),
  };
}

function StoryPageRows({
  offset,
  filters,
  last,
  onMore,
  onOpen,
}: {
  readonly offset: number;
  readonly filters: StoryFilters;
  readonly last: boolean;
  readonly onMore: () => void;
  readonly onOpen: (storyId: string) => void;
}) {
  const gt = useGT();
  const { environmentId, product, members } = useAceProduct();
  const query = useAceRead(environmentId, "stories", storyParams(product.id, offset, filters));
  const page = readStoryPage(query.data);
  if (query.data === null)
    return query.error ? (
      <AceErrorState error={query.error} onRetry={query.refresh} />
    ) : (
      <AceLoading>
        <T>Loading…</T>
      </AceLoading>
    );
  if (offset === 0 && page.items.length === 0)
    return (
      <AceEmpty>
        <T>No user stories match.</T>
      </AceEmpty>
    );
  return (
    <>
      <ul className="divide-y border-b">
        {page.items.map(({ story, moduleLabel }) => (
          <li key={story.id}>
            <button
              type="button"
              onClick={() => onOpen(story.id)}
              className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-accent/40"
            >
              <StatusDot status={story.status ?? "TODO"} />
              <span className="w-20 shrink-0 font-mono text-2xs text-muted-foreground">
                {storyRef(product.key, story.storyNumber)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{story.title ?? story.narrative}</span>
                {moduleLabel ? (
                  <span className="block truncate text-xs text-muted-foreground">
                    {moduleLabel}
                  </span>
                ) : null}
              </span>
              <span className="text-xs text-muted-foreground">
                {statusLabel(gt, story.status ?? "TODO")}
              </span>
              {story.assigneeUserIds.length > 0 ? (
                <AvatarStack people={peopleFor(story.assigneeUserIds, members)} />
              ) : (
                <span className="text-xs text-muted-foreground">
                  <T>Unassigned</T>
                </span>
              )}
              <span className="w-24 text-right text-xs text-muted-foreground">
                {story.tasks.length === 0
                  ? gt`No linked tasks`
                  : gt`${{ count: story.tasks.length }} task(s)`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {last && page.hasMore ? (
        <div className="flex justify-center p-3">
          <Button size="xs" variant="outline" onClick={onMore}>
            <T>Load more</T>
          </Button>
        </div>
      ) : null}
    </>
  );
}

function CreateStoryDialog({
  onClose,
  onCreated,
}: {
  readonly onClose: () => void;
  readonly onCreated: () => void;
}) {
  const gt = useGT();
  const { environmentId, product, members } = useAceProduct();
  const write = useAceWrite(environmentId);
  const modules = readModules(
    useAceRead(environmentId, "modules", { productId: product.id, lean: "true" }).data,
  );
  const [moduleId, setModuleId] = useState("");
  const [title, setTitle] = useState("");
  const [narrative, setNarrative] = useState("");
  const [criteria, setCriteria] = useState("");
  const [assignees, setAssignees] = useState<ReadonlyArray<string>>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!moduleId) return setError(gt`Pick a module.`);
    if (narrative.trim().length < 2) return setError(gt`Narrative must be at least 2 characters.`);
    setBusy(true);
    const result = await write(
      "story.create",
      {},
      {
        productModuleId: moduleId,
        title: title.trim(),
        narrative: narrative.trim(),
        ...(criteria.trim() ? { successCriteria: criteria.trim() } : {}),
        ...(assignees.length > 0 ? { assigneeUserIds: assignees } : {}),
      },
    );
    setBusy(false);
    if (!result.ok) return setError(readApiError(result, gt`Could not create user story`));
    aceToast.success(gt`User story created`);
    onCreated();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-xl">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Add user story</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <fieldset disabled={busy} className="grid gap-3">
              <AceSelect
                ariaLabel={gt`Module`}
                className="w-full"
                value={moduleId}
                options={[
                  { value: "", label: gt`Select a module` },
                  ...modules.map((module) => ({ value: module.id, label: module.title })),
                ]}
                onChange={setModuleId}
              />
              <div className="grid gap-1.5">
                <Label htmlFor="ace-story-title">
                  <T>Title</T>
                </Label>
                <Input
                  id="ace-story-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ace-story-narrative">
                  <T>Narrative</T>
                </Label>
                <Textarea
                  id="ace-story-narrative"
                  rows={3}
                  value={narrative}
                  onChange={(event) => setNarrative(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ace-story-criteria">
                  <T>Success criteria</T>
                </Label>
                <Textarea
                  id="ace-story-criteria"
                  rows={3}
                  value={criteria}
                  onChange={(event) => setCriteria(event.target.value)}
                />
              </div>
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
                    {member.name}
                  </label>
                ))}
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
              <T>Create</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function StorySheet({
  storyId,
  onClose,
}: {
  readonly storyId: string;
  readonly onClose: () => void;
}) {
  const { environmentId } = useAceProduct();
  const query = useAceRead(environmentId, "story.get", { storyId });
  const story = readStory(query.data);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetPopup
        side="right"
        showCloseButton={false}
        className="w-[min(92vw,32rem)] max-w-[32rem]"
      >
        {story ? (
          <StoryDetail
            key={`${story.id}:${query.dataUpdatedAt}`}
            story={story}
            onClose={onClose}
            onChanged={query.refresh}
          />
        ) : query.error ? (
          <AceErrorState error={query.error} onRetry={query.refresh} />
        ) : (
          <AceLoading>
            <T>Loading user story…</T>
          </AceLoading>
        )}
      </SheetPopup>
    </Sheet>
  );
}

function StoryDetail({
  story,
  onClose,
  onChanged,
}: {
  readonly story: AceStory;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const { environmentId, product, members, openTask } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [title, setTitle] = useState(story.title ?? "");
  const [narrative, setNarrative] = useState(story.narrative);
  const [criteria, setCriteria] = useState(story.successCriteria ?? "");
  const [status, setStatus] = useState(story.status ?? "TODO");
  const [cascade, setCascade] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = storyRef(product.key, story.storyNumber) ?? story.id;
  const save = async () => {
    const patch: Record<string, unknown> = {};
    if (title !== (story.title ?? "")) patch.title = title;
    if (narrative !== story.narrative) patch.narrative = narrative;
    if (criteria !== (story.successCriteria ?? "")) patch.successCriteria = criteria;
    if (status !== (story.status ?? "TODO")) {
      patch.status = status;
      if (cascade) patch.updateChildTaskStatuses = true;
    }
    if (Object.keys(patch).length === 0) return aceToast.success(gt`No changes to save`);
    setBusy(true);
    const result = await write("story.update", { storyId: story.id }, patch);
    setBusy(false);
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not save changes`));
    aceToast.success(gt`Changes saved`);
    onChanged();
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <StatusDot status={story.status ?? "TODO"} />
        <span className="font-mono text-xs text-muted-foreground">{ref}</span>
        <SheetTitle className="sr-only">{story.title ?? ref}</SheetTitle>
        <div className="ml-auto flex gap-1">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Copy link`}
            onClick={() =>
              void writeTextToClipboard(ref).then(() => aceToast.success(gt`Link copied`))
            }
          >
            <CopyIcon />
          </Button>
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
            <XIcon />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={busy} className="grid gap-3 p-4">
          <Input
            aria-label={gt`Title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <AceSelect
              ariaLabel={gt`Status`}
              value={status}
              options={KANBAN_STATUSES.map((value) => ({ value, label: statusLabel(gt, value) }))}
              onChange={setStatus}
            />
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={cascade}
                onCheckedChange={(checked) => setCascade(checked === true)}
              />
              <T>Also set every task of this story</T>
            </label>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ace-story-detail-narrative">
              <T>Narrative</T>
            </Label>
            <Textarea
              id="ace-story-detail-narrative"
              rows={4}
              value={narrative}
              onChange={(event) => setNarrative(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ace-story-detail-criteria">
              <T>Success criteria</T>
            </Label>
            <Textarea
              id="ace-story-detail-criteria"
              rows={4}
              value={criteria}
              onChange={(event) => setCriteria(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              <T>Assignees</T>
            </span>
            {story.assigneeUserIds.length > 0 ? (
              <AvatarStack people={peopleFor(story.assigneeUserIds, members)} />
            ) : (
              <span className="text-muted-foreground">
                <T>Unassigned</T>
              </span>
            )}
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void save()}>
              <T>Save changes</T>
            </Button>
          </div>
        </fieldset>
        <section className="border-t p-4">
          <h3 className="mb-2 text-sm font-medium">
            <T>Tasks</T>
          </h3>
          {story.tasks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <T>No linked tasks</T>
            </p>
          ) : (
            <ul className="space-y-1">
              {story.tasks.map((task) => (
                <li key={task.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-sm hover:bg-accent/40"
                    onClick={() => {
                      onClose();
                      openTask(task.id);
                    }}
                  >
                    <StatusDot status={task.status} />
                    <span className="font-mono text-2xs text-muted-foreground">
                      {taskRef(product.key, task)}
                    </span>
                    <span className="truncate">{task.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
