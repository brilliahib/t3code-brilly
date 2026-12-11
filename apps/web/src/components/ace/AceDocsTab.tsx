import { T, useGT } from "gt-react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  FileTextIcon,
  FolderIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { readDocument, readDocuments, readFolders, type AceDocument } from "./aceModel";
import {
  aceToast,
  AceEmpty,
  AceErrorState,
  AceLoading,
  AceSelect,
  formatDateTime,
  readApiError,
  useAceProduct,
  useAceRead,
  useAceWrite,
} from "./aceShared";

const UNGROUPED = "ungrouped";
const NEW_DOCUMENT_KINDS = ["PRD", "BRD", "FSD", "TD", "MOM"] as const;
const FILTER_KINDS = [
  "PRD",
  "BRD",
  "FSD",
  "TD",
  "MOM",
  "ModuleSpec",
  "DIAGRAM",
  "SLIDES",
  "FILE",
] as const;

export function AceDocsTab() {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const write = useAceWrite(environmentId);
  const [folderId, setFolderId] = useState<string>(UNGROUPED);
  const [kind, setKind] = useState("");
  const [archived, setArchived] = useState(false);
  const [needle, setNeedle] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<string>("PRD");
  const folders = useAceRead(environmentId, "documents.folders", { productId: product.id });
  const docs = useAceRead(environmentId, "documents", {
    productId: product.id,
    folderId,
    ...(kind ? { kind } : {}),
    ...(archived ? { archived: "true" } : {}),
  });
  const folderList = readFolders(folders.data);
  const term = needle.trim().toLowerCase();
  const documents = readDocuments(docs.data).filter(
    (doc) => !term || doc.title.toLowerCase().includes(term),
  );
  const refresh = () => {
    folders.refresh();
    docs.refresh();
  };

  const run = async (
    op: Parameters<typeof write>[0],
    params: Record<string, string>,
    body: unknown,
    success: string | null,
    fallback: string,
  ) => {
    const result = await write(op, params, body);
    if (!result.ok) {
      aceToast.error(readApiError(result, fallback));
      return null;
    }
    if (success) aceToast.success(success);
    refresh();
    return result.data;
  };

  const createFolder = () => {
    const name = window.prompt(gt`Folder name`, gt`e.g. Specifications`);
    if (name?.trim())
      void run(
        "folder.create",
        {},
        { productId: product.id, name: name.trim() },
        gt`Folder created`,
        gt`Could not create folder`,
      );
  };
  const renameFolder = (id: string, current: string) => {
    const name = window.prompt(gt`Folder name`, current);
    if (name?.trim() && name.trim() !== current)
      void run(
        "folder.rename",
        { folderId: id },
        { name: name.trim() },
        gt`Folder renamed`,
        gt`Could not rename folder`,
      );
  };
  const deleteFolder = (id: string) => {
    if (!window.confirm(gt`Delete this folder?`)) return;
    void run(
      "folder.delete",
      { folderId: id },
      undefined,
      gt`Folder deleted`,
      gt`Could not delete folder`,
    ).then(() => setFolderId(UNGROUPED));
  };
  const createDocument = async () => {
    const title = window.prompt(gt`Document title`);
    if (!title?.trim()) return;
    const created = await run(
      "document.create",
      {},
      {
        productId: product.id,
        title: title.trim(),
        kind: newKind,
        ...(folderId !== UNGROUPED ? { folderId } : {}),
      },
      null,
      gt`Could not create document`,
    );
    const doc = readDocument(created);
    if (doc) setOpenId(doc.id);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-56 shrink-0 flex-col border-r">
        <header className="flex items-center gap-2 border-b px-3 py-2">
          <h3 className="flex-1 text-xs font-medium">
            <T>Folders</T>
          </h3>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`New folder`}
            onClick={createFolder}
          >
            <FolderPlusIcon />
          </Button>
        </header>
        <nav className="min-h-0 flex-1 overflow-y-auto p-2" aria-label={gt`Folders`}>
          <FolderButton
            active={folderId === UNGROUPED}
            onClick={() => setFolderId(UNGROUPED)}
            label={gt`Ungrouped`}
          />
          {folderList.map((folder) => (
            <div key={folder.id} className="group flex items-center">
              <FolderButton
                active={folderId === folder.id}
                onClick={() => setFolderId(folder.id)}
                label={folder.name}
                count={folder.documentCount}
              />
              <Button
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Rename folder`}
                onClick={() => renameFolder(folder.id, folder.name)}
              >
                <PencilIcon />
              </Button>
              <Button
                size="icon-micro"
                variant="ghost-destructive"
                aria-label={gt`Delete folder`}
                onClick={() => deleteFolder(folder.id)}
              >
                <TrashIcon />
              </Button>
            </div>
          ))}
        </nav>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <Input
            size="sm"
            type="search"
            className="w-56"
            value={needle}
            onChange={(event) => setNeedle(event.target.value)}
            placeholder={gt`Search documents`}
            aria-label={gt`Search documents`}
          />
          <AceSelect
            ariaLabel={gt`Kind`}
            value={kind}
            options={[
              { value: "", label: gt`All kinds` },
              ...FILTER_KINDS.map((value) => ({ value, label: value })),
            ]}
            onChange={setKind}
          />
          <label className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={archived}
              onCheckedChange={(checked) => setArchived(checked === true)}
            />
            <T>Show archived files</T>
          </label>
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Refresh documents`}
              onClick={refresh}
            >
              <RefreshCwIcon />
            </Button>
            <AceSelect
              ariaLabel={gt`New document type`}
              className="min-w-20"
              value={newKind}
              options={NEW_DOCUMENT_KINDS.map((value) => ({ value, label: value }))}
              onChange={setNewKind}
            />
            <Button size="xs" onClick={() => void createDocument()}>
              <PlusIcon />
              <T>Add new document</T>
            </Button>
          </div>
        </div>
        {docs.data === null ? (
          docs.error ? (
            <AceErrorState error={docs.error} onRetry={docs.refresh} />
          ) : (
            <AceLoading>
              <T>Loading documents…</T>
            </AceLoading>
          )
        ) : documents.length === 0 ? (
          <AceEmpty>
            <T>No documents here.</T>
          </AceEmpty>
        ) : (
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
            {documents.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                folders={folderList}
                onOpen={() => setOpenId(doc.id)}
                onRename={() => {
                  const title = window.prompt(gt`Document title`, doc.title);
                  if (title?.trim() && title.trim() !== doc.title)
                    void run(
                      "document.rename",
                      { documentId: doc.id },
                      { title: title.trim() },
                      gt`Renamed`,
                      gt`Could not rename`,
                    );
                }}
                onMove={(target) =>
                  void run(
                    "document.move",
                    { documentId: doc.id },
                    { folderId: target },
                    null,
                    gt`Could not move document`,
                  )
                }
                onArchive={() => {
                  if (window.confirm(gt`Archive this file?`))
                    void run(
                      "document.archive",
                      { documentId: doc.id },
                      undefined,
                      gt`File archived`,
                      gt`Could not archive file`,
                    );
                }}
                onRestore={() =>
                  void run(
                    "document.restore",
                    { documentId: doc.id },
                    undefined,
                    gt`File restored`,
                    gt`Could not restore file`,
                  )
                }
              />
            ))}
          </ul>
        )}
      </div>
      <Sheet open={openId !== null} onOpenChange={(value) => !value && setOpenId(null)}>
        <SheetPopup
          side="right"
          showCloseButton={false}
          className="w-[min(94vw,44rem)] max-w-[44rem]"
        >
          {openId ? <DocumentViewer documentId={openId} onClose={() => setOpenId(null)} /> : null}
        </SheetPopup>
      </Sheet>
    </div>
  );
}

function FolderButton({
  active,
  onClick,
  label,
  count,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly label: string;
  readonly count?: number | null;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent",
        active && "bg-accent font-medium",
      )}
    >
      <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
      {count !== undefined && count !== null ? (
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>
      ) : null}
    </button>
  );
}

function DocumentRow({
  doc,
  folders,
  onOpen,
  onRename,
  onMove,
  onArchive,
  onRestore,
}: {
  readonly doc: AceDocument;
  readonly folders: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly onOpen: () => void;
  readonly onRename: () => void;
  readonly onMove: (folderId: string | null) => void;
  readonly onArchive: () => void;
  readonly onRestore: () => void;
}) {
  const gt = useGT();
  return (
    <li className="flex items-center gap-3 px-4 py-2 text-sm">
      <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onOpen}>
        <span className="block truncate font-medium">{doc.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {[doc.author, formatDateTime(doc.updatedAt)].filter(Boolean).join(" · ")}
        </span>
      </button>
      {doc.kind ? (
        <Badge size="sm" variant="outline">
          {doc.kind}
        </Badge>
      ) : null}
      {doc.version ? (
        <span className="font-mono text-2xs text-muted-foreground">v{doc.version}</span>
      ) : null}
      <AceSelect
        ariaLabel={gt`Move to folder`}
        className="min-w-28 max-w-36"
        value={doc.folderId ?? ""}
        options={[
          { value: "", label: gt`Ungrouped` },
          ...folders.map((folder) => ({ value: folder.id, label: folder.name })),
        ]}
        onChange={(value) => onMove(value || null)}
      />
      <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Rename`} onClick={onRename}>
        <PencilIcon />
      </Button>
      {doc.kind === "FILE" ? (
        doc.archivedAt ? (
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Restore`} onClick={onRestore}>
            <ArchiveRestoreIcon />
          </Button>
        ) : (
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Archive`} onClick={onArchive}>
            <ArchiveIcon />
          </Button>
        )
      ) : null}
    </li>
  );
}

function DocumentViewer({
  documentId,
  onClose,
}: {
  readonly documentId: string;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { environmentId, webUrl } = useAceProduct();
  const query = useAceRead(environmentId, "document.get", { documentId });
  const doc = readDocument(query.data);
  const isFile = doc?.kind === "FILE";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{doc?.title ?? ""}</h2>
        <SheetTitle className="sr-only">{doc?.title ?? ""}</SheetTitle>
        {doc?.kind ? (
          <Badge size="sm" variant="outline">
            {doc.kind}
          </Badge>
        ) : null}
        {webUrl ? (
          <Button
            size="xs"
            variant="outline"
            render={
              <a
                href={`${webUrl}/documents/${documentId}`}
                target="_blank"
                rel="noreferrer noopener"
              />
            }
          >
            <T>Open in ACE</T>
          </Button>
        ) : null}
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {doc === null ? (
          query.error ? (
            <AceErrorState error={query.error} onRetry={query.refresh} />
          ) : (
            <AceLoading>
              <T>Loading document…</T>
            </AceLoading>
          )
        ) : isFile ? (
          <p className="text-sm text-muted-foreground">
            <T>This is an uploaded file. Open it in ACE to download it.</T>
          </p>
        ) : doc.content ? (
          <pre className="font-sans text-sm whitespace-pre-wrap">{doc.content}</pre>
        ) : (
          <p className="text-sm text-muted-foreground">
            <T>This document is empty. Edit it in ACE.</T>
          </p>
        )}
      </div>
    </div>
  );
}
