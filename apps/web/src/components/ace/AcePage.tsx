import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ExternalLinkIcon,
  KanbanSquareIcon,
  RefreshCwIcon,
  SettingsIcon,
  StarIcon,
} from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { aceEnvironment } from "../../state/ace";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { AceConnectForm } from "./AceConnectForm";
import { AceProductView } from "./AceProductView";
import {
  markStarred,
  readProducts,
  readStarredProductIds,
  readWorkspaces,
  sidebarProducts,
  type AceProduct,
} from "./aceModel";
import { AceErrorState, AceLoading, AceSelect, useAceRead } from "./aceShared";
import type { AceSearch } from "./aceSearch";

const SIDEBAR_PRODUCT_SLOTS = 5;
const StoredWorkspace = Schema.NullOr(Schema.String);

export function AcePage() {
  const environmentId = usePrimaryEnvironmentId();
  return (
    <SidebarInset
      {...workspaceAreaProps("ace", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {environmentId === null ? (
        <AceLoading>
          <T>Connecting…</T>
        </AceLoading>
      ) : (
        <AceWorkspace environmentId={environmentId} />
      )}
    </SidebarInset>
  );
}

function AceWorkspace({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const status = useEnvironmentQuery(aceEnvironment.status({ environmentId, input: {} }));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [storedWorkspace, setStoredWorkspace] = useLocalStorage(
    "ace.currentWorkspaceId",
    null,
    StoredWorkspace,
  );
  const connected = status.data?.configured === true && status.data.user !== null;
  const workspaces = useAceRead(environmentId, "workspaces", connected ? {} : null);
  const workspaceList = readWorkspaces(workspaces.data);
  const requested = search.ws ?? storedWorkspace;
  const workspace =
    workspaceList.find((candidate) => candidate.id === requested) ?? workspaceList[0] ?? null;
  const products = useAceRead(
    environmentId,
    "products",
    workspace ? { workspaceId: workspace.id } : null,
  );
  const mine = useAceRead(
    environmentId,
    "products.mine",
    workspace ? { workspaceId: workspace.id } : null,
  );
  const allProducts = sidebarProducts(
    markStarred(readProducts(products.data), readStarredProductIds(mine.data)),
  );
  const [showAllProducts, setShowAllProducts] = useState(false);
  const starredProducts = allProducts.filter((product) => product.starred);
  const starredOnly = starredProducts.length > 0 && !showAllProducts;
  const productList = starredOnly ? starredProducts : allProducts;
  const selected =
    search.product === undefined
      ? null
      : (allProducts.find(
          (product) =>
            product.key?.toLowerCase() === search.product?.toLowerCase() ||
            product.id === search.product,
        ) ?? null);

  const selectWorkspace = (id: string) => {
    setStoredWorkspace(id);
    void navigate({ search: { ws: id } });
  };
  const selectProduct = (product: AceProduct) =>
    void navigate({
      search: (previous) => ({
        ws: previous.ws ?? workspace?.id,
        product: product.key ?? product.id,
        tab: previous.tab,
      }),
    });

  const header = (
    <WorkspacePageHeader electron={isElectron} className="border-b">
      <WorkspaceBreadcrumb ariaLabel={gt`ACE workspace breadcrumb`} className="flex-1">
        <WorkspaceBreadcrumbItem current>
          <h1 className="truncate">
            <WorkspaceBreadcrumbText>
              <T>ACE Workspace</T>
            </WorkspaceBreadcrumbText>
          </h1>
        </WorkspaceBreadcrumbItem>
      </WorkspaceBreadcrumb>
      {status.data?.user ? (
        <span className="hidden truncate text-xs text-muted-foreground sm:inline">
          {status.data.user.name}
        </span>
      ) : null}
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Refresh ACE`}
        onClick={() => {
          status.refresh();
          workspaces.refresh();
          products.refresh();
          mine.refresh();
        }}
      >
        <RefreshCwIcon />
      </Button>
      {connected ? (
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`ACE connection settings`}
          onClick={() => setSettingsOpen(true)}
        >
          <SettingsIcon />
        </Button>
      ) : null}
    </WorkspacePageHeader>
  );

  if (status.data === null && status.isPending)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <AceLoading>
          <T>Loading ACE…</T>
        </AceLoading>
      </div>
    );

  if (!connected)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <div className="flex flex-1 flex-col items-center overflow-y-auto scrollbar-gutter-both px-6 py-10">
          <div className="mb-6 flex w-full max-w-lg flex-col gap-2">
            <KanbanSquareIcon className="size-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold">
              <T>Connect ACE</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                See your ACE products, sprints, backlog and requests here. T3 Code calls ACE as you,
                with your personal API key.
              </T>
            </p>
            {status.data?.error ? (
              <p role="alert" className="text-sm text-destructive">
                {status.data.error}
              </p>
            ) : null}
          </div>
          <AceConnectForm
            environmentId={environmentId}
            status={status.data}
            onSaved={() => {
              status.refresh();
              workspaces.refresh();
            }}
          />
        </div>
      </div>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-64 shrink-0 flex-col border-r max-md:hidden">
          <div className="border-b p-3">
            {workspaces.error && workspaceList.length === 0 ? (
              <AceErrorState error={workspaces.error} onRetry={workspaces.refresh} />
            ) : (
              <AceSelect
                ariaLabel={gt`ACE workspace`}
                className="w-full"
                value={workspace?.id ?? ""}
                options={workspaceList.map((candidate) => ({
                  value: candidate.id,
                  label: candidate.name,
                }))}
                onChange={selectWorkspace}
              />
            )}
          </div>
          <ProductList
            products={productList}
            starredOnly={starredOnly}
            hasStarred={starredProducts.length > 0}
            starredResolved={mine.data !== null || mine.error !== null}
            onToggleStarredOnly={() => setShowAllProducts((value) => !value)}
            loading={products.isPending && products.data === null}
            error={products.error}
            selectedId={selected?.id ?? null}
            onSelect={selectProduct}
          />
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="border-b p-2 md:hidden">
            <AceSelect
              ariaLabel={gt`ACE product`}
              className="w-full"
              value={selected?.id ?? ""}
              options={productList.map((product) => ({ value: product.id, label: product.name }))}
              onChange={(id) => {
                const product = productList.find((candidate) => candidate.id === id);
                if (product) selectProduct(product);
              }}
            />
          </div>
          {workspace === null ? (
            workspaces.isPending ? (
              <AceLoading>
                <T>Loading workspaces…</T>
              </AceLoading>
            ) : (
              <p className="p-6 text-sm text-muted-foreground">
                <T>You are not a member of any ACE workspace.</T>
              </p>
            )
          ) : search.product === undefined ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <KanbanSquareIcon className="size-8" />
              <T>Pick a product to open its board.</T>
            </div>
          ) : (
            <AceProductView
              key={`${workspace.id}:${search.product}`}
              environmentId={environmentId}
              workspaceId={workspace.id}
              productKey={search.product}
              listed={selected}
              me={status.data?.user?.id ?? null}
              webUrl={status.data?.webUrl ?? null}
            />
          )}
        </main>
      </div>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              <T>ACE connection</T>
            </DialogTitle>
          </DialogHeader>
          <div className="px-6 pb-6">
            <AceConnectForm
              environmentId={environmentId}
              status={status.data}
              onSaved={() => {
                setSettingsOpen(false);
                status.refresh();
                workspaces.refresh();
                products.refresh();
              }}
            />
          </div>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function ProductList({
  products,
  starredOnly,
  hasStarred,
  starredResolved,
  onToggleStarredOnly,
  loading,
  error,
  selectedId,
  onSelect,
}: {
  readonly products: ReadonlyArray<AceProduct>;
  readonly starredOnly: boolean;
  readonly hasStarred: boolean;
  readonly starredResolved: boolean;
  readonly onToggleStarredOnly: () => void;
  readonly loading: boolean;
  readonly error: string | null;
  readonly selectedId: string | null;
  readonly onSelect: (product: AceProduct) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? products.filter(
        (product) =>
          product.name.toLowerCase().includes(needle) ||
          (product.key ?? "").toLowerCase().includes(needle),
      )
    : products;
  const visible = needle || showAll ? filtered : filtered.slice(0, SIDEBAR_PRODUCT_SLOTS);
  if (loading)
    return (
      <AceLoading>
        <T>Loading products…</T>
      </AceLoading>
    );
  if (error && products.length === 0) return <AceErrorState error={error} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3 pb-2">
        <Input
          size="sm"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={gt`Search products`}
          aria-label={gt`Search products`}
        />
      </div>
      <div className="flex items-center gap-2 px-3 pb-1">
        <p className="flex-1 text-2xs font-medium text-muted-foreground">
          {starredOnly ? <T>Starred products</T> : <T>All products</T>}
        </p>
        {hasStarred ? (
          <Button size="xs" variant="ghost-muted" onClick={onToggleStarredOnly}>
            {starredOnly ? <T>Show all</T> : <T>Starred only</T>}
          </Button>
        ) : null}
      </div>
      {hasStarred || !starredResolved ? null : (
        <p className="px-3 pb-1 text-2xs text-muted-foreground">
          <T>No starred products found. Star a product in ACE to pin it here.</T>
        </p>
      )}
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-label={gt`ACE products`}>
        {visible.length === 0 ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">
            <T>No products in this workspace yet.</T>
          </p>
        ) : (
          visible.map((product) => (
            <button
              key={product.id}
              type="button"
              onClick={() => onSelect(product)}
              aria-current={product.id === selectedId ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent",
                product.id === selectedId && "bg-accent font-medium",
              )}
            >
              <ProductIcon product={product} />
              <span className="min-w-0 flex-1 truncate">{product.name}</span>
              {product.starred ? (
                <StarIcon
                  aria-label={gt`Starred`}
                  className="size-3 shrink-0 fill-warning text-warning"
                />
              ) : product.myRole === "MANAGER" ? (
                <Badge size="sm" variant="secondary">
                  <T>Manager</T>
                </Badge>
              ) : null}
            </button>
          ))
        )}
        {!needle && filtered.length > SIDEBAR_PRODUCT_SLOTS ? (
          <Button
            size="xs"
            variant="ghost-muted"
            className="mt-1 w-full justify-start"
            onClick={() => setShowAll((open) => !open)}
          >
            {showAll ? <T>See less</T> : <T>See more</T>}
          </Button>
        ) : null}
      </nav>
    </div>
  );
}

export function ProductIcon({
  product,
  className,
}: {
  readonly product: Pick<AceProduct, "name" | "color" | "logoUrl">;
  readonly className?: string;
}) {
  return product.logoUrl ? (
    <img
      src={product.logoUrl}
      alt=""
      className={cn("size-5 shrink-0 rounded object-cover", className)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded text-3xs font-semibold text-white",
        className,
      )}
      style={{ backgroundColor: product.color ?? "#64748b" }}
    >
      {product.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function OpenInAceButton({ href }: { readonly href: string | null }) {
  if (!href) return null;
  return (
    <Button
      size="xs"
      variant="outline"
      render={<a href={href} target="_blank" rel="noreferrer noopener" />}
    >
      <T>Open in ACE</T>
      <ExternalLinkIcon />
    </Button>
  );
}
