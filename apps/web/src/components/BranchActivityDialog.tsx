import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  type BranchActivity,
  type EnvironmentId,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  GitBranchIcon,
  CloudIcon,
  MonitorIcon,
  RefreshCwIcon,
  BotIcon,
  GitForkIcon,
  SlidersHorizontalIcon,
  GitCommitHorizontalIcon,
  ChevronRightIcon,
  FilePenLineIcon,
  FilePlus2Icon,
  FileCheck2Icon,
  CircleAlertIcon,
} from "lucide-react";
import { useState } from "react";
import * as Schema from "effect/Schema";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { Switch } from "./ui/switch";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentIdentities, useConnectedEnvironmentIds } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { serverEnvironment } from "~/state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { cn } from "~/lib/utils";
import { Dialog, DialogPopup, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Popover, PopoverTrigger, PopoverPopup } from "./ui/popover";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { ProviderInstanceIcon } from "./chat/ProviderInstanceIcon";
import { MiddleTruncate } from "./ui/middle-truncate";
import { Input } from "./ui/input";
import { branchName, commitGraph, laneColor } from "./BranchActivity.logic";

interface Target {
  environmentId: EnvironmentId;
  cwd: string;
  projectId?: ProjectId | undefined;
}
type OpenThread = (ref: ScopedThreadRef) => void;

export default function BranchActivityDialog(
  props: Target & { threadRef?: ScopedThreadRef | null; onClose: () => void },
) {
  const gt = useGT();
  const [showAgents, setShowAgents] = useLocalStorage(
    "t3code:branch-activity:show-agents",
    true,
    Schema.Boolean,
  );
  const thread = useQuietThreadShell(props.threadRef ?? null);
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const connected = useConnectedEnvironmentIds();
  const navigate = useNavigate();
  const current = projects.find(
    (p) =>
      p.environmentId === props.environmentId && p.id === (props.projectId ?? thread?.projectId),
  );
  const key = current?.repositoryIdentity?.canonicalKey;
  const targets: Target[] = [
    { environmentId: props.environmentId, projectId: current?.id, cwd: props.cwd },
  ];
  if (key && !key.startsWith("\0")) {
    for (const project of projects) {
      if (project !== current && project.repositoryIdentity?.canonicalKey === key) {
        targets.push({
          environmentId: project.environmentId,
          projectId: project.id,
          cwd: project.workspaceRoot,
        });
      }
    }
  }
  const [open, setOpen] = useState(true);
  const [machineKey, setMachineKey] = useState<string | null>(null);
  const targetKey = (t: Target) => JSON.stringify([t.environmentId, t.cwd]);
  const active = targets.find((t) => targetKey(t) === machineKey) ?? targets[0]!;
  const openThread: OpenThread = (ref) => {
    props.onClose();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(visible) => {
        if (!visible) props.onClose();
      }}
    >
      <DialogPopup className="h-[min(84dvh,49rem)] max-w-6xl overflow-hidden">
        <DialogHeader>
          <div className="flex min-w-0 items-center gap-2.5 pr-8">
            <GitForkIcon className="size-5 shrink-0 text-muted-foreground" />
            <DialogTitle>
              <T>Branch activity</T>
            </DialogTitle>
            <DialogDescription className="hidden min-w-0 flex-1 sm:block">
              <SharedTooltipTrigger render={<span className="block truncate" />} label={active.cwd}>
                {current?.title ?? active.cwd}
              </SharedTooltipTrigger>
            </DialogDescription>
            <div className="ml-auto shrink-0">
              <Popover>
                <PopoverTrigger
                  render={<Button size="icon-xs" variant="ghost" aria-label={gt`Settings`} />}
                >
                  <SlidersHorizontalIcon />
                </PopoverTrigger>
                <PopoverPopup width="md" padding="compact">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">
                      <T>Show agent details</T>
                    </span>
                    <Switch
                      size="sm"
                      aria-label={gt`Show agent details`}
                      checked={showAgents}
                      onCheckedChange={setShowAgents}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <T>
                      Match commits to T3 threads on each machine to show the account and model.
                      This setting stays on this device.
                    </T>
                  </p>
                  <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                    <T>
                      Remote branches reflect the last fetch on each machine. Squash merges and
                      cherry-picks can still appear unmerged.
                    </T>
                  </p>
                </PopoverPopup>
              </Popover>
            </div>
          </div>
        </DialogHeader>
        <div className="relative min-h-0 flex-1">
          <div className="h-12 border-y bg-sidebar/40 pr-12">
            <div className="flex h-full items-center gap-5 overflow-x-auto px-5">
              {targets.map((target) => (
                <Machine
                  key={targetKey(target)}
                  target={target}
                  showAgents={showAgents}
                  selected={active === target}
                  select={() => setMachineKey(targetKey(target))}
                  connected={connected.includes(target.environmentId)}
                  label={
                    environments.find((e) => e.environmentId === target.environmentId)?.label ??
                    target.environmentId
                  }
                  openThread={openThread}
                />
              ))}
            </div>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

type BranchFocus = { ref: string; color: number };

function Machine({
  target,
  showAgents,
  selected,
  select,
  label,
  connected,
  openThread,
}: {
  target: Target;
  showAgents: boolean;
  selected: boolean;
  select: () => void;
  label: string;
  connected: boolean;
  openThread: OpenThread;
}) {
  const { environmentId, cwd, projectId } = target;

  const [focus, setFocus] = useState<BranchFocus | null>(null);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);
  const gt = useGT();
  const readFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const readThreads = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const allowed = readFiles && readThreads;
  const query = useEnvironmentQuery(
    connected && allowed
      ? reviewEnvironment.branchActivity({
          environmentId,
          input: {
            cwd,
            ...(showAgents && projectId ? { projectId } : {}),
            ...(focus ? { focus: focus.ref } : {}),
          },
        })
      : null,
    useMessages(),
  );
  const data = query.data;
  const unmerged = data?.refs.filter((r) => r.merged === false).length;
  const dirty = data?.worktrees.filter(
    (t) => t.changes && Object.values(t.changes).some(Boolean),
  ).length;
  const unavailable = data?.worktrees.filter((t) => !t.changes).length;
  return (
    <div className="shrink-0">
      <button
        type="button"
        aria-pressed={selected}
        onClick={select}
        className="flex h-12 items-center gap-2 border-b-2 border-transparent px-1 text-left text-muted-foreground motion-safe:transition-colors hover:text-foreground aria-pressed:border-foreground/70 aria-pressed:text-foreground"
      >
        <span className="relative">
          <MonitorIcon className="size-4" />
          <span
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-background",
              connected && allowed && !query.error ? "bg-success" : "bg-muted-foreground",
            )}
          />
        </span>
        <span className="flex items-center gap-2.5">
          <span className="max-w-44 truncate text-sm font-medium">{label}</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
            {!connected ? (
              gt`Offline`
            ) : !allowed ? (
              gt`Access required`
            ) : query.error ? (
              gt`Unavailable`
            ) : !data ? (
              gt`Loading…`
            ) : (
              <>
                {data.base && <span>{gt`${{ count: unmerged }} unmerged`}</span>}
                <span
                  className={dirty ? "text-warning-foreground" : "text-muted-foreground"}
                >{gt`${{ count: dirty }} dirty`}</span>
                {!!unavailable && <span>{gt`${{ count: unavailable }} unavailable`}</span>}
              </>
            )}
          </span>
        </span>
      </button>
      {selected && (
        <section className="absolute inset-x-0 top-12 bottom-0 flex min-h-0 flex-col">
          <div className="absolute -top-10 right-3 flex h-8 items-center">
            {allowed && connected && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Refresh`}
                disabled={query.isPending}
                onClick={query.refresh}
              >
                <RefreshCwIcon className={cn(query.isPending && "motion-safe:animate-spin")} />
              </Button>
            )}
          </div>
          {query.error ? (
            <p className="p-4 text-sm text-destructive">{query.error}</p>
          ) : !data ? (
            <p className="p-6 text-sm text-muted-foreground">
              {!connected ? gt`Offline` : !allowed ? gt`Access required` : gt`Loading…`}
            </p>
          ) : (
            <Repository
              data={data}
              showAgents={showAgents}
              environmentId={environmentId}
              focus={focus}
              setFocus={setFocus}
              search={search}
              setSearch={setSearch}
              pending={pending}
              setPending={setPending}
              openThread={openThread}
            />
          )}
        </section>
      )}
    </div>
  );
}

type Worktree = BranchActivity["worktrees"][number];

function ChangeLabels({ trees }: { trees: readonly Worktree[] }) {
  const gt = useGT();
  const statuses = [
    {
      count: trees.filter((t) => t.changes?.unstaged).length,
      label: gt`Unstaged`,
      Icon: FilePenLineIcon,
      tone: "text-warning-foreground",
    },
    {
      count: trees.filter((t) => t.changes?.untracked).length,
      label: gt`Untracked`,
      Icon: FilePlus2Icon,
      tone: "text-muted-foreground",
    },
    {
      count: trees.filter((t) => t.changes?.staged).length,
      label: gt`Staged`,
      Icon: FileCheck2Icon,
      tone: "text-success-foreground",
    },
    {
      count: trees.filter((t) => t.changes?.truncated).length,
      label: gt`Partial`,
      Icon: CircleAlertIcon,
      tone: "text-muted-foreground",
    },
    {
      count: trees.filter((t) => !t.changes).length,
      label: gt`Unavailable`,
      Icon: CircleAlertIcon,
      tone: "text-muted-foreground",
    },
  ];
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
      {statuses.map(
        ({ count, Icon, label, tone }) =>
          count > 0 && (
            <span
              key={label}
              className={cn("inline-flex items-center gap-1 whitespace-nowrap", tone)}
            >
              <Icon className="size-3.5" />
              {trees.length > 1 && <span>{count}</span>}
              {label}
            </span>
          ),
      )}
    </span>
  );
}

function WorkingChanges({ worktrees }: { worktrees: BranchActivity["worktrees"] }) {
  const gt = useGT();
  const trees = worktrees.filter(
    (tree) => !tree.changes || Object.values(tree.changes).some(Boolean),
  );
  if (!trees.length) return null;
  const name = (tree: Worktree) => (tree.ref ? branchName(tree.ref) : tree.sha.slice(0, 8));
  return (
    <details className="group shrink-0 border-b text-xs">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 motion-safe:transition-colors hover:bg-foreground/5 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-90" />
        <span className="mr-auto flex min-w-0 items-center gap-2 font-medium">
          {gt`Worktrees`}
          {trees.length === 1 ? (
            <span className="flex min-w-0 max-w-44 text-muted-foreground">
              <MiddleTruncate value={name(trees[0]!)} />
            </span>
          ) : (
            <span className="text-muted-foreground">{trees.length}</span>
          )}
        </span>
        <ChangeLabels trees={trees} />
      </summary>
      <div className="max-h-36 overflow-y-auto bg-sidebar/40 px-4">
        {trees.map((tree) => (
          <div
            key={tree.path}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/50 py-2 first:border-0"
          >
            <span className="flex min-w-0 flex-1 basis-44 flex-col">
              <MiddleTruncate value={name(tree)} />
              <span className="flex text-2xs text-muted-foreground">
                <MiddleTruncate value={tree.path} />
              </span>
            </span>
            <ChangeLabels trees={[tree]} />
          </div>
        ))}
      </div>
    </details>
  );
}

const rowHeight = 48;
const y = (i: number) => rowHeight * i + rowHeight / 2;

function Repository({
  data,
  showAgents,
  environmentId,
  focus,
  setFocus,
  search,
  setSearch,
  pending,
  setPending,
  openThread,
}: {
  data: BranchActivity;
  showAgents: boolean;
  environmentId: EnvironmentId;
  focus: BranchFocus | null;
  setFocus: (selection: BranchFocus | null) => void;
  search: string;
  setSearch: (value: string) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
  openThread: OpenThread;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const providers = new Map(Object.entries(config?.settings.providerInstances ?? {}));
  const selected = data.refs.find((tip) => tip.ref === focus?.ref);
  const graph = commitGraph(data.commits, data.refs, selected ? focus?.color : 0);
  const narrow = useMediaQuery("max-sm");
  const spacing = narrow
    ? Math.max(3, Math.min(13, Math.floor(150 / graph.width)))
    : Math.max(7, Math.min(15, Math.floor(350 / graph.width)));
  const x = (lane: number) => lane * spacing + 20;
  const dense = spacing < 11;
  const compact = narrow && dense;
  const [highlight, setHighlight] = useState<number | null>(null);
  const trace = (color: number) => ({
    onPointerEnter: () => setHighlight(color),
    onPointerLeave: () => setHighlight(null),
    onFocus: () => setHighlight(color),
    onBlur: () => setHighlight(null),
  });
  const refsBySha = new Map<string, string[]>();
  for (const tip of data.refs) {
    const names = refsBySha.get(tip.sha) ?? [];
    names.push(branchName(tip.ref));
    refsBySha.set(tip.sha, names);
  }
  const refs = data.refs.filter(
    (tip) =>
      (!pending || tip.merged === false) &&
      branchName(tip.ref).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-1 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex max-h-40 min-h-0 min-w-0 flex-col border-b bg-sidebar/45 md:max-h-none md:border-r md:border-b-0">
          <div className="flex flex-col gap-2 p-3">
            <Input
              type="search"
              size="compact"
              placeholder={gt`Find a branch`}
              aria-label={gt`Find a branch`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="flex items-center gap-1">
              <Button
                aria-pressed={!pending}
                variant={!pending ? "outline" : "ghost"}
                size="xs"
                onClick={() => setPending(false)}
              >
                <T>All branches</T>
              </Button>
              {data.base && (
                <Button
                  aria-pressed={pending}
                  variant={pending ? "outline" : "ghost"}
                  size="xs"
                  onClick={() => setPending(true)}
                >
                  <T>Unmerged</T>
                </Button>
              )}
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto px-2 pb-2">
            {refs.map((tip) => {
              const remote = tip.ref.startsWith("refs/remotes/");
              const Icon = remote ? CloudIcon : GitBranchIcon;
              const color = graph.colors.get(tip.sha)!;
              const name = branchName(tip.ref);
              return (
                <button
                  key={tip.ref}
                  {...trace(color)}
                  type="button"
                  aria-pressed={selected === tip}
                  onClick={() => setFocus(selected === tip ? null : { ref: tip.ref, color })}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm motion-safe:transition-colors motion-safe:duration-150 hover:bg-foreground/5 aria-pressed:bg-foreground/10"
                >
                  <Icon
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-label={remote ? gt`Remote` : gt`Local`}
                  />
                  <SharedTooltipTrigger
                    render={<span className="flex min-w-0 flex-1" />}
                    label={tip.ref + " · " + tip.sha}
                  >
                    <span className="sr-only">{name}</span>
                    <MiddleTruncate value={name} aria-hidden showTitle={false} tail={8} />
                  </SharedTooltipTrigger>
                  {!remote && !tip.upstream && (
                    <span className="text-3xs text-muted-foreground">{gt`No upstream`}</span>
                  )}
                  {tip.merged === false && (
                    <span
                      role="img"
                      aria-label={gt`Unmerged`}
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: laneColor(color) }}
                    />
                  )}
                </button>
              );
            })}
            {refs.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">{gt`No matching branches`}</p>
            )}
          </div>
        </div>
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4 text-xs">
            <GitCommitHorizontalIcon className="size-4 text-muted-foreground" />
            {selected ? (
              <Button size="xs" variant="outline" onClick={() => setFocus(null)}>
                <T>All branches</T>
              </Button>
            ) : null}
            <span className="min-w-0 truncate font-medium">
              {selected ? <MiddleTruncate value={branchName(selected.ref)} /> : gt`Commit history`}
            </span>
            <span className="ml-auto truncate text-muted-foreground">
              {data.base ? gt`Base · ${{ branch: branchName(data.base) }}` : gt`No default branch`}
            </span>
          </div>
          <WorkingChanges worktrees={data.worktrees} />
          <div
            className="min-h-0 flex-1 overflow-auto motion-safe:animate-step-in"
            key={selected?.ref ?? "all"}
          >
            <div
              className="relative w-full"
              style={{ minWidth: x(graph.width) + (compact ? 180 : 275) }}
            >
              <svg
                aria-hidden
                className="pointer-events-none absolute top-0 left-0"
                width={x(graph.width)}
                height={data.commits.length * rowHeight}
              >
                {graph.edges.map((edge) => (
                  <path
                    key={edge.from + "-" + edge.target}
                    className="motion-safe:transition-opacity motion-safe:duration-150"
                    opacity={
                      highlight === null ||
                      highlight === edge.color ||
                      highlight === graph.nodes[edge.from]!.color
                        ? 1
                        : 0.22
                    }
                    stroke={laneColor(edge.color)}
                    strokeWidth={spacing < 6 ? 1 : dense ? 1.4 : 1.75}
                    fill="none"
                    d={`M${x(edge.lane)} ${y(edge.from)} C${x(edge.lane)} ${y(edge.from) + 13} ${x(edge.target)} ${y(edge.from) + 9} ${x(edge.target)} ${y(edge.from) + 22} V${y(edge.to)}`}
                  />
                ))}
                {graph.nodes.map((node, i) => (
                  <g
                    key={data.commits[i]!.sha}
                    className="motion-safe:transition-opacity motion-safe:duration-150"
                    opacity={highlight === null || highlight === node.color ? 1 : 0.32}
                  >
                    <circle
                      cx={x(node.lane)}
                      cy={y(i)}
                      r={dense ? 3.75 : 5}
                      fill={laneColor(node.color)}
                      className="stroke-background"
                      strokeWidth={1.5}
                    />
                    {node.parents.length > 1 && (
                      <circle
                        cx={x(node.lane)}
                        cy={y(i)}
                        r={dense ? 1.25 : 2}
                        className="fill-background"
                      />
                    )}
                  </g>
                ))}
              </svg>
              {data.commits.map((commit, i) => {
                const agent = showAgents ? commit.agent : null;
                const model =
                  agent?.modelSource === "requested"
                    ? gt`${{ model: agent.model }} (requested)`
                    : agent?.model;
                const names = refsBySha.get(commit.sha);
                const color = laneColor(graph.nodes[i]!.color);
                const provider = agent ? providers.get(agent.instance) : undefined;
                const badge = names && (
                  <SharedTooltipTrigger
                    render={
                      <span
                        className="inline-flex min-w-0 max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium"
                        style={{
                          color: `color-mix(in srgb, ${color} 62%, var(--foreground))`,
                          backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                        }}
                      />
                    }
                    label={names.join(", ")}
                  >
                    <GitBranchIcon className="size-3 shrink-0" />
                    <MiddleTruncate value={names[0]!} tail={7} showTitle={false} />
                    {names.length > 1 && <span>+{names.length - 1}</span>}
                  </SharedTooltipTrigger>
                );
                return (
                  <div
                    key={commit.sha}
                    {...trace(graph.nodes[i]!.color)}
                    className="flex items-center gap-3 border-b border-border/35 pr-4 text-sm motion-safe:transition-colors motion-safe:duration-150 hover:bg-foreground/[0.035]"
                    style={{ height: rowHeight }}
                  >
                    <div
                      className="min-w-0 flex-1"
                      style={{ paddingLeft: x(graph.width) + (dense ? 10 : 0) }}
                    >
                      <div className="flex items-center gap-2">
                        <SharedTooltipTrigger
                          render={<span className="truncate" />}
                          label={
                            <>
                              <div>{commit.subject}</div>
                              <code>{commit.sha}</code>
                              <div>{commit.committedAt}</div>
                            </>
                          }
                        >
                          {commit.subject}
                        </SharedTooltipTrigger>
                        {badge && <div className="hidden max-w-1/3 shrink-0 sm:flex">{badge}</div>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="max-w-1/3 shrink-0 truncate">{commit.author}</span>
                        {agent && (
                          <SharedTooltipTrigger
                            label={`${provider?.displayName || agent.instance} · ${model} · ${agent.title}`}
                            render={
                              <button
                                className="flex min-w-0 items-center gap-1 hover:underline"
                                type="button"
                                onClick={() =>
                                  openThread({ environmentId, threadId: agent.threadId })
                                }
                              />
                            }
                          >
                            <span className="mr-1 h-3 border-l" />
                            {provider ? (
                              <ProviderInstanceIcon
                                driverKind={provider.driver}
                                displayName={provider.displayName || agent.instance}
                                size="compact"
                                showBadge={false}
                              />
                            ) : (
                              <BotIcon className="size-3.5 shrink-0" />
                            )}
                            <span className="truncate">
                              <span className="font-medium text-foreground/85">
                                {provider?.displayName || agent.instance}
                              </span>{" "}
                              · {model} · {agent.title}
                            </span>
                          </SharedTooltipTrigger>
                        )}
                      </div>
                    </div>
                    <div
                      className={cn(
                        "shrink-0 text-right text-2xs text-muted-foreground tabular-nums",
                        compact && "sr-only",
                      )}
                    >
                      <code className="select-all text-foreground/75">
                        {commit.sha.slice(0, 8)}
                      </code>
                      <div>{new Date(commit.committedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {!data.commits.length && (
              <div className="p-6 text-sm text-muted-foreground">
                <T>No commits yet</T>
              </div>
            )}
          </div>
        </div>
      </div>
      {data.truncated && (
        <p className="shrink-0 border-t px-4 py-1.5 text-2xs text-muted-foreground">
          <T>Showing recent activity only. Select a branch to focus its history.</T>
        </p>
      )}
    </div>
  );
}
