import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArchiveIcon, LockIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { AceActiveSprintsTab } from "./AceActiveSprintsTab";
import { AceBacklogTab } from "./AceBacklogTab";
import { AceDocsTab } from "./AceDocsTab";
import { AceModulesTab } from "./AceModulesTab";
import { AceOverviewTab } from "./AceOverviewTab";
import { ProductIcon, OpenInAceButton } from "./AcePage";
import { AceRequestsTab } from "./AceRequestsTab";
import { AceTaskDrawer } from "./AceTaskDrawer";
import { AceUserStoriesTab } from "./AceUserStoriesTab";
import {
  computeGates,
  readMembers,
  readMyAccess,
  readProduct,
  readWorkspaceRole,
  resolveStatusOrder,
  type AceProduct,
} from "./aceModel";
import { AceErrorState, AceLoading, AceProductProvider, useAceRead } from "./aceShared";
import { ACE_TABS, type AceSearch, type AceTab } from "./aceSearch";
import { Badge } from "../ui/badge";

/** Path segment ace-web uses for each tab, for "Open in ACE". */
const WEB_TAB_PATH: Record<AceTab, string> = {
  overview: "overview",
  docs: "documents",
  modules: "modules",
  "user-stories": "user-stories",
  backlog: "backlog",
  "active-sprints": "active-sprints",
  requests: "requests",
};

export function AceProductView({
  environmentId,
  workspaceId,
  productKey,
  listed,
  me,
  webUrl,
}: {
  readonly environmentId: EnvironmentId;
  readonly workspaceId: string;
  readonly productKey: string;
  readonly listed: AceProduct | null;
  readonly me: string | null;
  readonly webUrl: string | null;
}) {
  const gt = useGT();
  const search: AceSearch = useSearch({ from: "/_chat/ace" });
  const navigate = useNavigate({ from: "/ace" });
  const resolved = useAceRead(
    environmentId,
    "product.resolve",
    listed === null ? { workspaceId, key: productKey } : null,
  );
  const productId = listed?.id ?? readProduct(resolved.data)?.id ?? null;
  const productQuery = useAceRead(environmentId, "product.get", productId ? { productId } : null);
  const access = useAceRead(environmentId, "product.myAccess", productId ? { productId } : null);
  const workspaceAccess = useAceRead(environmentId, "workspace.myAccess", { workspaceId });
  const members = useAceRead(environmentId, "workspace.members", { workspaceId });
  const full = readProduct(productQuery.data);
  const product = full
    ? { ...full, myRole: listed?.myRole ?? full.myRole, starred: listed?.starred ?? false }
    : null;
  const tab: AceTab = search.tab ?? "active-sprints";

  const failure = resolved.failure ?? productQuery.failure;
  if (product === null) {
    if (failure !== null) {
      const reason =
        typeof failure === "object" && failure !== null && "reason" in failure
          ? failure.reason
          : null;
      return reason === "forbidden" ? (
        <AceErrorState
          error={gt`This product is protected. Only product managers, team members, and workspace admins can access it.`}
        />
      ) : reason === "not-found" ? (
        <AceErrorState error={gt`We could not find that product in your workspace.`} />
      ) : (
        <AceErrorState
          error={resolved.error ?? productQuery.error ?? gt`Could not load product.`}
          onRetry={() => {
            resolved.refresh();
            productQuery.refresh();
          }}
        />
      );
    }
    return (
      <AceLoading>
        <T>Loading product…</T>
      </AceLoading>
    );
  }
  if (!product.canAccess)
    return (
      <AceErrorState
        error={gt`This product is protected. Only product managers, team members, and workspace admins can access it.`}
      />
    );

  const gates = computeGates(readMyAccess(access.data), readWorkspaceRole(workspaceAccess.data));
  const tabLabel = (value: AceTab) => {
    switch (value) {
      case "overview":
        return gt({ context: "ACE product tab" })`Overview`;
      case "docs":
        return gt({ context: "ACE product tab" })`Docs`;
      case "modules":
        return gt({ context: "ACE product tab" })`Modules`;
      case "user-stories":
        return gt({ context: "ACE product tab" })`User Stories`;
      case "backlog":
        return gt({ context: "ACE product tab" })`Backlog`;
      case "active-sprints":
        return gt({ context: "ACE product tab" })`Active Sprints`;
      case "requests":
        return gt({ context: "ACE product tab" })`Requests`;
    }
  };
  const openTask = (taskId: string) =>
    void navigate({ search: (previous) => ({ ...previous, task: taskId }) });
  const productWebUrl =
    webUrl && product.key ? `${webUrl}/board/${product.key}/${WEB_TAB_PATH[tab]}` : null;

  return (
    <AceProductProvider
      value={{
        environmentId,
        workspaceId,
        product,
        me,
        gates,
        members: readMembers(members.data),
        columns: resolveStatusOrder(product.statusOrder),
        webUrl,
        openTask,
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b px-4 pt-3 pb-2">
          <ProductIcon product={product} className="size-7 text-xs" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-sm font-semibold">{product.name}</h2>
              {product.key ? (
                <span className="font-mono text-xs text-muted-foreground">{product.key}</span>
              ) : null}
              {product.isProtected ? (
                <LockIcon aria-label={gt`Protected`} className="size-3 text-muted-foreground" />
              ) : null}
              {gates.isOwnerOrManager ? (
                <Badge size="sm" variant="secondary">
                  {readMyAccess(access.data).role}
                </Badge>
              ) : null}
            </div>
          </div>
          <OpenInAceButton href={productWebUrl} />
        </div>
        {product.archivedAt ? (
          <p className="flex items-center gap-2 border-b bg-warning/8 px-4 py-2 text-xs text-warning-foreground">
            <ArchiveIcon className="size-3.5" />
            <T>This product is archived.</T>
          </p>
        ) : null}
        <nav
          aria-label={gt`Product sections`}
          className="flex shrink-0 gap-1 overflow-x-auto border-b px-3"
        >
          {ACE_TABS.map((value) => (
            <button
              key={value}
              type="button"
              aria-current={value === tab ? "page" : undefined}
              onClick={() =>
                void navigate({
                  search: (previous) => ({
                    ws: previous.ws,
                    product: previous.product,
                    tab: value,
                  }),
                })
              }
              className={cn(
                "-mb-px shrink-0 border-b-2 px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors",
                value === tab
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tabLabel(value)}
            </button>
          ))}
        </nav>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tab === "overview" ? (
            <AceOverviewTab
              onOpenTab={(next) =>
                void navigate({
                  search: (previous) => ({ ws: previous.ws, product: previous.product, tab: next }),
                })
              }
            />
          ) : tab === "docs" ? (
            <AceDocsTab />
          ) : tab === "modules" ? (
            <AceModulesTab />
          ) : tab === "user-stories" ? (
            <AceUserStoriesTab />
          ) : tab === "backlog" ? (
            <AceBacklogTab />
          ) : tab === "active-sprints" ? (
            <AceActiveSprintsTab />
          ) : (
            <AceRequestsTab />
          )}
        </div>
      </div>
      {search.task ? (
        <AceTaskDrawer
          taskId={search.task}
          onClose={() =>
            void navigate({ search: (previous) => ({ ...previous, task: undefined }) })
          }
        />
      ) : null}
    </AceProductProvider>
  );
}
