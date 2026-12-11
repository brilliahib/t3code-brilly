import { T, useGT } from "gt-react";
import { ChevronRightIcon, ClockIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { ProductIcon } from "./AcePage";
import { KANBAN_STATUSES, readGantt, readSprints, readStatusCounts, storyRef } from "./aceModel";
import type { AceTab } from "./aceSearch";
import {
  AceLoading,
  AceSelect,
  AvatarStack,
  formatDate,
  StatusDot,
  statusLabel,
  todayIso,
  useAceProduct,
  useAceRead,
} from "./aceShared";

const DAY_MS = 86_400_000;

export function AceOverviewTab({ onOpenTab }: { readonly onOpenTab: (tab: AceTab) => void }) {
  const gt = useGT();
  const { environmentId, product } = useAceProduct();
  const [now] = useState(() => new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(Math.floor(now.getMonth() / 3) + 1);
  const counts = useAceRead(environmentId, "tasks.statusCounts", { productId: product.id });
  const sprints = useAceRead(environmentId, "backlog.sprints", { productId: product.id });
  const gantt = useAceRead(environmentId, "product.moduleGantt", {
    productId: product.id,
    year: String(year),
    quarter: String(quarter),
  });
  const [openModule, setOpenModule] = useState<string | null>(null);

  if (counts.data === null || sprints.data === null)
    return counts.error || sprints.error ? (
      <p role="alert" className="p-6 text-sm text-destructive">
        {counts.error ?? sprints.error}
      </p>
    ) : (
      <AceLoading>
        <T>Loading overview…</T>
      </AceLoading>
    );

  const statusCounts = readStatusCounts(counts.data);
  const today = todayIso();
  const activeSprints = readSprints(sprints.data)
    .filter((sprint) => sprint.status === "STARTED")
    .toSorted((left, right) => (left.endDate ?? "").localeCompare(right.endDate ?? ""));
  const ganttData = readGantt(gantt.data);
  const start = ganttData.quarterStart ? Date.parse(ganttData.quarterStart) : NaN;
  const end = ganttData.quarterEnd ? Date.parse(ganttData.quarterEnd) : NaN;
  const span = end - start;
  const bar = (from: string | null, to: string | null) => {
    if (!from || !to || !Number.isFinite(span) || span <= 0) return null;
    const left = Math.max(0, (Date.parse(from) - start) / span);
    const right = Math.min(1, (Date.parse(to) - start + DAY_MS) / span);
    return right <= left ? null : { left: `${left * 100}%`, width: `${(right - left) * 100}%` };
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
        <section className="flex items-start gap-4">
          <ProductIcon product={product} className="size-12 text-lg" />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">
              <T>Product</T>
            </p>
            <h3 className="text-lg font-semibold">{product.name}</h3>
            {product.key ? (
              <p className="font-mono text-xs text-muted-foreground">{product.key}</p>
            ) : null}
            {product.description ? (
              <p className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">
                {product.description}
              </p>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button size="xs" variant="outline" onClick={() => onOpenTab("docs")}>
              <T>Docs</T>
            </Button>
            <Button size="xs" variant="outline" onClick={() => onOpenTab("modules")}>
              <T>Modules</T>
            </Button>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {KANBAN_STATUSES.map((status) => (
            <div key={status} className="rounded-lg border p-3">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <StatusDot status={status} />
                {statusLabel(gt, status)}
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {statusCounts[status] ?? 0}
              </p>
            </div>
          ))}
        </section>

        <section className="rounded-lg border">
          <header className="flex items-center justify-between border-b px-4 py-2">
            <h4 className="text-sm font-medium">
              <T>Active sprints</T>
            </h4>
            <Button size="xs" variant="ghost-muted" onClick={() => onOpenTab("active-sprints")}>
              <T>Open board</T>
              <ChevronRightIcon />
            </Button>
          </header>
          {activeSprints.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">
              <T>No sprint is running.</T>
            </p>
          ) : (
            <ul className="divide-y">
              {activeSprints.map((sprint) => {
                const daysLeft = sprint.endDate
                  ? Math.round(
                      (Date.parse(sprint.endDate.slice(0, 10)) - Date.parse(today)) / DAY_MS,
                    )
                  : null;
                return (
                  <li key={sprint.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{sprint.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
                    </span>
                    {daysLeft !== null ? (
                      <span
                        className={cn(
                          "flex items-center gap-1 text-xs",
                          daysLeft < 0 ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        <ClockIcon className="size-3" />
                        {daysLeft < 0
                          ? gt`${{ days: -daysLeft }}d overdue`
                          : gt`${{ days: daysLeft }}d left`}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-lg border">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
            <h4 className="text-sm font-medium">
              <T>Module timeline</T>
            </h4>
            <div className="flex gap-2">
              <AceSelect
                ariaLabel={gt`Year`}
                className="min-w-20"
                value={String(year)}
                options={[-1, 0, 1].map((offset) => {
                  const value = String(now.getFullYear() + offset);
                  return { value, label: value };
                })}
                onChange={(value) => setYear(Number(value))}
              />
              <AceSelect
                ariaLabel={gt`Quarter`}
                className="min-w-20"
                value={String(quarter)}
                options={[1, 2, 3, 4].map((value) => ({
                  value: String(value),
                  label: `Q${value}`,
                }))}
                onChange={(value) => setQuarter(Number(value))}
              />
            </div>
          </header>
          {gantt.data === null && gantt.isPending ? (
            <AceLoading>
              <T>Loading timeline…</T>
            </AceLoading>
          ) : ganttData.modules.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">
              <T>No modules are planned in this quarter.</T>
            </p>
          ) : (
            <ul className={cn("divide-y", gantt.isPending && "opacity-60")}>
              {ganttData.modules.map((module) => {
                const position = bar(module.startDate, module.endDate);
                const open = openModule === module.moduleId;
                return (
                  <li key={module.moduleId}>
                    <button
                      type="button"
                      className="grid w-full grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-3 px-4 py-2 text-left text-sm hover:bg-accent/40"
                      aria-expanded={open}
                      onClick={() => setOpenModule(open ? null : module.moduleId)}
                    >
                      <span className="flex min-w-0 items-center gap-1">
                        <ChevronRightIcon
                          className={cn(
                            "size-3 shrink-0 transition-transform",
                            open && "rotate-90",
                          )}
                        />
                        <span className="truncate">{module.moduleTitle}</span>
                      </span>
                      <span className="relative h-3 rounded bg-muted">
                        {position ? (
                          <span
                            className="absolute inset-y-0 rounded bg-info/30"
                            style={{ left: position.left, width: position.width }}
                          >
                            <span
                              className="absolute inset-y-0 left-0 rounded bg-info"
                              style={{
                                width: `${module.totalTasks === 0 ? 0 : (module.doneTasks / module.totalTasks) * 100}%`,
                              }}
                            />
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {module.doneTasks}/{module.totalTasks}
                      </span>
                    </button>
                    {open ? (
                      <ul className="bg-muted/30 px-4 py-2">
                        {module.userStories.length === 0 ? (
                          <li className="py-1 text-xs text-muted-foreground">
                            <T>No user stories.</T>
                          </li>
                        ) : (
                          module.userStories.map((story) => (
                            <li
                              key={story.userStoryId}
                              className="flex items-center gap-2 py-1 text-xs"
                            >
                              <StatusDot status={story.status ?? "TODO"} />
                              <span className="font-mono text-muted-foreground">
                                {storyRef(product.key, story.storyNumber)}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{story.title}</span>
                              <AvatarStack people={story.assignees} />
                              <span className="text-muted-foreground tabular-nums">
                                {story.doneTasks}/{story.totalTasks}
                              </span>
                            </li>
                          ))
                        )}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
