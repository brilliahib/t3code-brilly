import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PlusIcon, RefreshCwIcon, TrashIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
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
  asArray,
  asRecord,
  readModules,
  readStory,
  storyRef,
  type AceModule,
  type AceStory,
} from "./aceModel";
import type { AceSearch } from "./aceSearch";
import {
  aceToast,
  AceEmpty,
  AceErrorState,
  AceLoading,
  formatDate,
  readApiError,
  StatusDot,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

/** Every story node found anywhere in a prd-tree answer. */
function storiesInTree(tree: unknown): AceStory[] {
  const found: AceStory[] = [];
  const walk = (node: unknown) => {
    const record = asRecord(node);
    if (!record) return asArray(node).forEach(walk);
    if ("storyNumber" in record && "narrative" in record) {
      const story = readStory(record);
      if (story) found.push(story);
      return;
    }
    Object.values(record).forEach((value) => {
      if (value !== null && typeof value === "object") walk(value);
    });
  };
  walk(tree);
  return found;
}

export function AceModulesTab() {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const query = useAceRead(environmentId, "modules", { productId: product.id });
  const [needle, setNeedle] = useState("");
  const [editing, setEditing] = useState<AceModule | "new" | null>(null);
  const modules = readModules(query.data).toSorted((left, right) =>
    (right.createdAt ?? "").localeCompare(left.createdAt ?? ""),
  );
  const term = needle.trim().toLowerCase();
  const visible = term
    ? modules.filter(
        (module) =>
          module.title.toLowerCase().includes(term) ||
          (module.description ?? "").toLowerCase().includes(term),
      )
    : modules;
  const openModule = (id: string | undefined) =>
    void navigate({ search: (previous) => ({ ...previous, module: id }) });
  const open = modules.find((module) => module.id === search.module) ?? null;

  if (query.data === null)
    return query.error ? (
      <AceErrorState error={query.error} onRetry={query.refresh} />
    ) : (
      <AceLoading>
        <T>Loading modules…</T>
      </AceLoading>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Input
          size="sm"
          type="search"
          className="w-72"
          value={needle}
          onChange={(event) => setNeedle(event.target.value)}
          placeholder={gt`Search by title or description…`}
          aria-label={gt`Search modules`}
        />
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Refresh modules`}
            onClick={query.refresh}
          >
            <RefreshCwIcon />
          </Button>
          <Button size="xs" onClick={() => setEditing("new")}>
            <PlusIcon />
            <T>Add module</T>
          </Button>
        </div>
      </div>
      {visible.length === 0 ? (
        <AceEmpty>
          <T>No modules yet.</T>
        </AceEmpty>
      ) : (
        <div className="grid min-h-0 flex-1 auto-rows-min gap-3 overflow-y-auto p-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((module) => (
            <button
              key={module.id}
              type="button"
              onClick={() => openModule(module.id)}
              className="flex flex-col gap-1 rounded-lg border p-3 text-left hover:border-foreground/20"
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{module.title}</span>
                {module.version ? (
                  <span className="font-mono text-2xs text-muted-foreground">
                    v{module.version}
                  </span>
                ) : null}
              </span>
              {module.description ? (
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {module.description}
                </span>
              ) : null}
              <span className="text-2xs text-muted-foreground">
                {module.planStartDate || module.planEndDate ? (
                  `${formatDate(module.planStartDate) ?? "-"} – ${formatDate(module.planEndDate) ?? "-"}`
                ) : (
                  <T>No plan dates set</T>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      {editing !== null ? (
        <ModuleFormDialog
          module={editing === "new" ? null : editing}
          count={modules.length}
          onClose={() => setEditing(null)}
          onSaved={query.refresh}
        />
      ) : null}
      <Sheet open={open !== null} onOpenChange={(value) => !value && openModule(undefined)}>
        <SheetPopup
          side="right"
          showCloseButton={false}
          className="w-[min(92vw,32rem)] max-w-[32rem]"
        >
          {open ? (
            <ModuleDetail
              key={open.id}
              module={open}
              onClose={() => openModule(undefined)}
              onEdit={() => setEditing(open)}
              onDeleted={() => {
                openModule(undefined);
                query.refresh();
              }}
            />
          ) : null}
        </SheetPopup>
      </Sheet>
    </div>
  );
}

function ModuleDetail({
  module,
  onClose,
  onEdit,
  onDeleted,
}: {
  readonly module: AceModule;
  readonly onClose: () => void;
  readonly onEdit: () => void;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const write = useAceWrite(environmentId);
  const tree = useAceRead(
    environmentId,
    "document.prdTree",
    module.moduleSpecDocumentId ? { documentId: module.moduleSpecDocumentId } : null,
  );
  const stories = storiesInTree(tree.data);
  const canDelete = stories.length === 0;
  const remove = async () => {
    if (!window.confirm(gt`Delete this module?`)) return;
    const result = await write("module.delete", { productId: product.id, moduleId: module.id });
    if (!result.ok) return aceToast.error(readApiError(result, gt`Could not delete module`));
    aceToast.success(gt`Module deleted`);
    onDeleted();
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{module.title}</h2>
        <SheetTitle className="sr-only">{module.title}</SheetTitle>
        {module.version ? (
          <span className="font-mono text-xs text-muted-foreground">v{module.version}</span>
        ) : null}
        <Button size="xs" variant="outline" onClick={onEdit}>
          <T>Edit module</T>
        </Button>
        {canDelete ? (
          <Button
            size="icon-xs"
            variant="ghost-destructive"
            aria-label={gt`Delete module`}
            onClick={() => void remove()}
          >
            <TrashIcon />
          </Button>
        ) : null}
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="text-xs text-muted-foreground">
          {module.planStartDate || module.planEndDate ? (
            `${formatDate(module.planStartDate) ?? "-"} – ${formatDate(module.planEndDate) ?? "-"}`
          ) : (
            <T>No plan dates set</T>
          )}
        </p>
        {module.description ? (
          <p className="mt-3 text-sm whitespace-pre-wrap">{module.description}</p>
        ) : null}
        <h3 className="mt-5 mb-2 text-sm font-medium">
          <T>User stories</T>
        </h3>
        {!module.moduleSpecDocumentId ? (
          <p className="text-xs text-muted-foreground">
            <T>This module has no ModuleSpec yet. Create or link one in ACE.</T>
          </p>
        ) : tree.data === null && tree.isPending ? (
          <AceLoading>
            <T>Loading…</T>
          </AceLoading>
        ) : stories.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <T>No user stories.</T>
          </p>
        ) : (
          <ul className="space-y-2">
            {stories.map((story) => (
              <li key={story.id} className="rounded-md border p-2 text-sm">
                <p className="flex items-center gap-2">
                  <StatusDot status={story.status ?? "TODO"} />
                  <span className="font-mono text-2xs text-muted-foreground">
                    {storyRef(product.key, story.storyNumber)}
                  </span>
                  <span className="truncate">{story.title ?? story.narrative}</span>
                </p>
                {story.tasks.length > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {gt`${{ count: story.tasks.length }} task(s)`}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ModuleFormDialog({
  module,
  count,
  onClose,
  onSaved,
}: {
  readonly module: AceModule | null;
  readonly count: number;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [title, setTitle] = useState(module?.title ?? "");
  const [description, setDescription] = useState(module?.description ?? "");
  const [version, setVersion] = useState(module?.version ?? "1.0.0");
  const [start, setStart] = useState(module?.planStartDate ?? "");
  const [end, setEnd] = useState(module?.planEndDate ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!title.trim()) return setError(gt`Title is required.`);
    if (start && end && start > end) return setError(gt`Start date must be on or before end date`);
    setBusy(true);
    const body = {
      title: title.trim(),
      description: description.trim() || undefined,
      version: version.trim() || "1.0.0",
      planStartDate: start || undefined,
      planEndDate: end || undefined,
    };
    const result = module
      ? await write("module.update", { productId: product.id, moduleId: module.id }, body)
      : await write("module.create", { productId: product.id }, { ...body, sortOrder: count });
    setBusy(false);
    if (!result.ok) return setError(readApiError(result, gt`Could not save module`));
    aceToast.success(module ? gt`Module updated` : gt`Module created`);
    onSaved();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{module ? <T>Edit module</T> : <T>Add module</T>}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <fieldset disabled={busy} className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="ace-module-title">
                  <T>Title</T>
                </Label>
                <Input
                  id="ace-module-title"
                  placeholder={gt`e.g. Authentication`}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ace-module-description">
                  <T>Description</T>
                </Label>
                <Textarea
                  id="ace-module-description"
                  rows={3}
                  placeholder={gt`What does this module cover?`}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="ace-module-version">
                    <T>Version</T>
                  </Label>
                  <Input
                    id="ace-module-version"
                    value={version}
                    onChange={(event) => setVersion(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ace-module-start">
                    <T>Plan start</T>
                  </Label>
                  <Input
                    id="ace-module-start"
                    type="date"
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ace-module-end">
                    <T>Plan end</T>
                  </Label>
                  <Input
                    id="ace-module-end"
                    type="date"
                    value={end}
                    onChange={(event) => setEnd(event.target.value)}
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
      </DialogPopup>
    </Dialog>
  );
}
