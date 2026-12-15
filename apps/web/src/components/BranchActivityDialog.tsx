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
  UserRoundIcon,
  GitForkIcon,
  SlidersHorizontalIcon,
  ChevronDownIcon,
  MessageSquareIcon,
  FoldVerticalIcon,
  UnfoldVerticalIcon,
  FolderGit2Icon,
  XIcon,
  FilePenLineIcon,
  FilePlus2Icon,
  FileCheck2Icon,
  CircleAlertIcon,
} from "lucide-react";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import { useState } from "react";
import * as Schema from "effect/Schema";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import {
  readThreadShell,
  useProjects,
  useQuietThreadShell,
  useQuietThreadShells,
} from "~/state/entities";
import { useEnvironmentIdentities, useConnectedEnvironmentIds } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { serverEnvironment } from "~/state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { cn } from "~/lib/utils";
import { Dialog, DialogPopup, DialogTitle, DialogDescription } from "./ui/dialog";
import { Popover, PopoverTrigger, PopoverPopup } from "./ui/popover";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { ProviderInstanceIcon } from "./chat/ProviderInstanceIcon";
import { MiddleTruncate } from "./ui/middle-truncate";
import { Input } from "./ui/input";
import {
  branchName,
  commitGraph,
  historyRows,
  positionHistory,
  workingBranches,
  laneColor,
} from "./BranchActivity.logic";

const Attribution = Schema.Literals(["people", "agents", "both"]);
type Attribution = typeof Attribution.Type;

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
  const [previouslyEnabled] = useLocalStorage(
    "t3code:branch-activity:show-agents",
    true,
    Schema.Boolean,
  );
  const [attribution, setAttribution] = useLocalStorage(
    "t3code:branch-activity:attribution",
    previouslyEnabled ? "both" : "people",
    Attribution,
  );
  const view = useOwnerWindow();
  const thread = useQuietThreadShell(props.threadRef ?? null);
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const connected = useConnectedEnvironmentIds();
  const navigate = useNavigate();
  const local = projects.filter((p) => p.environmentId === props.environmentId);
  const owner = local.find((p) => p.id === (props.projectId ?? thread?.projectId));
  const atRoot =
    local.find((p) => p.workspaceRoot === props.cwd) ??
    local.find((p) => p.repositoryIdentity?.rootPath === props.cwd);
  const readFiles = useEnvironmentScope(props.environmentId, AuthFilesystemReadScope);
  const readThreads = useEnvironmentScope(props.environmentId, AuthOrchestrationReadScope);
  const projectId = atRoot?.id ?? owner?.id;
  // An exact workspace can lack Git metadata. Share the first machine's query in that case.
  const knownKey = atRoot?.repositoryIdentity?.canonicalKey;
  const checkout = useEnvironmentQuery(
    !knownKey && connected.includes(props.environmentId) && readFiles && readThreads
      ? reviewEnvironment.branchActivity({
          environmentId: props.environmentId,
          input: {
            cwd: props.cwd,
            ...(attribution !== "people" && projectId ? { projectId } : {}),
          },
        })
      : null,
    useMessages(),
  );
  const key = knownKey ?? checkout.data?.repositoryKey;
  const current =
    atRoot ?? (key ? local.find((p) => p.repositoryIdentity?.canonicalKey === key) : undefined);
  const targets: Target[] = [{ environmentId: props.environmentId, projectId, cwd: props.cwd }];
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
    const destination = resolveThreadOpenRoute(ref, readThreadShell(ref), view !== window);
    props.onClose();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(destination) });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(visible) => {
        if (!visible) props.onClose();
      }}
    >
      <DialogPopup initialFocus={false} className="h-[94dvh] max-w-[96rem] overflow-hidden">
        <header className="px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5 pr-8">
            <GitForkIcon className="size-4 shrink-0 text-muted-foreground" />
            <DialogTitle className="sr-only">
              <T>Branch activity</T>
            </DialogTitle>
            <span aria-hidden className="shrink-0 text-sm font-semibold">
              <T>Branch activity</T>
            </span>
            <span className="hidden text-muted-foreground/50 sm:block">/</span>
            <DialogDescription className="hidden min-w-0 flex-1 sm:block">
              <SharedTooltipTrigger render={<span className="block truncate" />} label={active.cwd}>
                {current?.title ?? active.cwd}
              </SharedTooltipTrigger>
            </DialogDescription>
            <div className="ml-auto shrink-0">
              <Popover>
                <PopoverTrigger
                  render={<Button size="compact" variant="ghost" aria-label={gt`Settings`} />}
                >
                  <SlidersHorizontalIcon />
                  {attribution === "both"
                    ? gt`People + agents`
                    : attribution === "people"
                      ? gt`People`
                      : gt`Agents`}
                </PopoverTrigger>
                <PopoverPopup width="md" padding="compact">
                  <div
                    className="flex items-center gap-1"
                    role="group"
                    aria-label={gt`Commit attribution`}
                  >
                    {(["people", "agents", "both"] as const).map((mode) => (
                      <Button
                        key={mode}
                        size="compact"
                        variant={attribution === mode ? "secondary" : "ghost"}
                        aria-pressed={attribution === mode}
                        onClick={() => setAttribution(mode)}
                      >
                        {mode === "people" ? gt`People` : mode === "agents" ? gt`Agents` : gt`Both`}
                      </Button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <T>
                      Choose People to skip thread lookup. Agents falls back to the Git author for
                      unmatched commits. This choice stays on this device.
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
        </header>
        <div className="relative min-h-0 flex-1">
          <div className="h-10 border-y bg-sidebar/40 pr-12">
            <div className="flex h-full items-center gap-3 overflow-x-auto px-3 lg:gap-5 lg:px-4">
              {targets.map((target) => (
                <Machine
                  key={targetKey(target)}
                  target={target}
                  attribution={attribution}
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
  attribution,
  selected,
  select,
  label,
  connected,
  openThread,
}: {
  target: Target;
  attribution: Attribution;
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
            ...(attribution !== "people" && projectId ? { projectId } : {}),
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
        className="flex h-10 items-center gap-2 border-b-2 border-transparent px-1 text-left text-muted-foreground motion-safe:transition-colors hover:text-foreground aria-pressed:border-foreground/70 aria-pressed:text-foreground"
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
          <span
            className={cn(
              "flex items-center gap-2 text-xs text-muted-foreground tabular-nums",
              !selected && connected && allowed && data && "max-lg:sr-only",
            )}
          >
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
        <section className="absolute inset-x-0 top-10 bottom-0 flex min-h-0 flex-col">
          <div className="absolute -top-9 right-3 flex h-8 items-center">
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
              attribution={attribution}
              target={target}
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
    <Popover>
      <PopoverTrigger render={<Button size="compact" variant="ghost" />}>
        <FolderGit2Icon />
        <span className="max-sm:sr-only">{gt`Worktrees`}</span>
        <span className="text-warning-foreground">{trees.length}</span>
        <ChevronDownIcon />
      </PopoverTrigger>
      <PopoverPopup width="lg" padding="compact">
        <div className="max-h-72 overflow-y-auto text-xs">
          <div className="border-b py-2">
            <ChangeLabels trees={trees} />
          </div>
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
      </PopoverPopup>
    </Popover>
  );
}

function WorkingDot() {
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Working`}
      className="relative flex size-2 shrink-0 rounded-full bg-success"
    >
      <span className="absolute -inset-1 rounded-full bg-success/60 blur-sm motion-safe:animate-pulse" />
    </span>
  );
}

function Repository({
  data,
  attribution,
  target,
  focus,
  setFocus,
  search,
  setSearch,
  pending,
  setPending,
  openThread,
}: {
  data: BranchActivity;
  attribution: Attribution;
  target: Target;
  focus: BranchFocus | null;
  setFocus: (selection: BranchFocus | null) => void;
  search: string;
  setSearch: (value: string) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
  openThread: OpenThread;
}) {
  const gt = useGT();
  const { environmentId, projectId, cwd } = target;
  const projects = useProjects();
  const project = projects.find((p) => p.environmentId === environmentId && p.id === projectId);
  const threads = useQuietThreadShells(false, attribution !== "people");
  const working = workingBranches(
    data,
    threads,
    environmentId,
    projectId,
    project?.workspaceRoot === cwd || project?.repositoryIdentity?.rootPath === cwd
      ? project.workspaceRoot
      : undefined,
  );
  const workers = Array.from(working, ([ref, group]) =>
    group.map((thread) => ({ ref, thread })),
  ).flat();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const providers = new Map(Object.entries(config?.settings.providerInstances ?? {}));
  const selected = data.refs.find((tip) => tip.ref === focus?.ref);
  const [picker, setPicker] = useState(false);
  const [compact, setCompact] = useState(true);
  const [highlight, setHighlight] = useState<number | null>(null);
  const mobile = useMediaQuery("max-sm");
  const small = useMediaQuery("max-lg");
  const rows = historyRows(data, compact);
  const graph = commitGraph(
    rows.map((row) => row.commit),
    data.refs,
    selected ? focus?.color : 0,
  );
  const spacing = Math.max(
    mobile ? 3 : small ? 4 : 7,
    Math.min(
      mobile ? 25 : small ? 27 : 34,
      Math.floor((mobile ? 115 : small ? 200 : 355) / graph.width),
    ),
  );
  const incoming = new Set(graph.edges.map((edge) => edge.to));
  const dense = spacing < 23;
  const inset = mobile ? 15 : small ? 22 : 36;
  const x = (lane: number) => inset + lane * spacing;
  const width = x(Math.max(0, graph.width - 1)) + inset;
  const trace = (color: number) => ({
    onPointerEnter: () => setHighlight(color),
    onPointerLeave: () => setHighlight(null),
    onFocus: () => setHighlight(color),
    onBlur: () => setHighlight(null),
  });
  const choose = (ref: string, color: number) => {
    setHighlight(null);
    setPicker(false);
    setSearch("");
    setFocus(selected?.ref === ref ? null : { ref, color });
  };
  const refs = data.refs.filter(
    (tip) =>
      (!pending || !data.base || tip.merged === false) &&
      branchName(tip.ref).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const { positions, height } = positionHistory(
    rows,
    selected,
    attribution !== "people",
    mobile,
    working,
  );
  const labelWidth = mobile ? "0px" : small ? "29%" : "clamp(16rem, 26%, 23rem)";
  const toggle = () => {
    setHighlight(null);
    setCompact(!compact);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 shrink-0 items-center gap-1 overflow-x-auto border-b px-2 py-1.5 sm:px-3">
        <Popover
          open={picker}
          onOpenChange={(v) => {
            setPicker(v);
            if (!v) setHighlight(null);
          }}
        >
          <PopoverTrigger render={<Button size="compact" variant="outline" />}>
            <GitBranchIcon />
            {selected ? (
              <span className="flex max-w-36">
                <MiddleTruncate value={branchName(selected.ref)} />
              </span>
            ) : (
              <T>All branches</T>
            )}
            <ChevronDownIcon />
          </PopoverTrigger>
          <PopoverPopup width="md" padding="compact" align="start">
            <Input
              type="search"
              size="compact"
              placeholder={gt`Find a branch`}
              aria-label={gt`Find a branch`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="flex gap-1 py-2">
              <Button
                size="xs"
                variant={!pending ? "secondary" : "ghost"}
                aria-pressed={!pending}
                onClick={() => setPending(false)}
              >
                <T>All branches</T>
              </Button>
              {data.base && (
                <Button
                  size="xs"
                  variant={pending ? "secondary" : "ghost"}
                  aria-pressed={pending}
                  onClick={() => setPending(true)}
                >
                  <T>Unmerged</T>
                </Button>
              )}
            </div>
            <div className="max-h-64 overflow-y-auto" onMouseLeave={() => setHighlight(null)}>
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
                    onClick={() => choose(tip.ref, color)}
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
                    {working.has(tip.ref) && <WorkingDot />}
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
          </PopoverPopup>
        </Popover>
        {selected && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`All branches`}
            onClick={() => setFocus(null)}
          >
            <XIcon />
          </Button>
        )}
        {data.base && !selected && (
          <Button
            size="compact"
            variant="ghost"
            onClick={() => {
              setPending(true);
              setSearch("");
              setPicker(true);
            }}
          >
            <PullRequestGlyph.merged />
            <span className="max-sm:sr-only">
              <T>Unmerged</T>
            </span>
          </Button>
        )}
        {workers.length > 0 && (
          <Popover>
            <PopoverTrigger render={<Button size="compact" variant="ghost" />}>
              <WorkingDot />
              <span aria-hidden>{gt`Working`}</span>
              <span className="tabular-nums">{workers.length}</span>
              <ChevronDownIcon />
            </PopoverTrigger>
            <PopoverPopup width="md" padding="compact">
              <div className="max-h-72 overflow-y-auto">
                {workers.map(({ ref, thread }) => {
                  const instance = thread.runtime?.providerInstanceId ?? thread.providerInstanceId;
                  const provider = providers.get(instance);
                  return (
                    <button
                      type="button"
                      key={thread.id}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-inset"
                      onClick={() => openThread({ environmentId, threadId: thread.id })}
                    >
                      {provider ? (
                        <ProviderInstanceIcon
                          driverKind={provider.driver}
                          displayName={provider.displayName || instance}
                          size="compact"
                          showBadge={false}
                        />
                      ) : (
                        <BotIcon className="size-4 shrink-0" />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm">{thread.title}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {provider?.displayName || instance} · {branchName(ref)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </PopoverPopup>
          </Popover>
        )}
        <WorkingChanges worktrees={data.worktrees} />
        <span
          className={cn(
            "ml-auto min-w-0 truncate text-xs text-muted-foreground",
            data.base && "hidden sm:block",
          )}
        >
          {data.base ? gt`Base · ${{ branch: branchName(data.base) }}` : gt`No default branch`}
        </span>
        <SharedTooltipTrigger
          label={compact ? gt`Expand commit history` : gt`Compact commit history`}
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={compact ? gt`Expand commit history` : gt`Compact commit history`}
              onClick={toggle}
            />
          }
        >
          {compact ? <UnfoldVerticalIcon /> : <FoldVerticalIcon />}
        </SharedTooltipTrigger>
      </div>
      <div
        key={selected?.ref ?? "all"}
        className="min-h-0 flex-1 overflow-auto px-2 py-2 motion-safe:animate-step-in sm:px-4 sm:py-3"
      >
        <div
          className="relative w-full"
          style={{ height, minWidth: width + (mobile ? 155 : small ? 340 : 545) }}
        >
          <svg
            aria-hidden
            className="pointer-events-none absolute top-0"
            style={{ left: labelWidth }}
            width={width}
            height={height}
          >
            {graph.edges.map((edge) => {
              const start = positions[edge.from]!.commitY;
              const end = positions[edge.to]?.commitY ?? height;
              const a = x(edge.lane),
                b = x(edge.target);
              const bend = Math.min(30, (end - start) * 0.72);
              const joining =
                positions[edge.to] && graph.nodes[edge.from]!.parents.length === 1 && a !== b;

              const color = joining ? graph.nodes[edge.from]!.color : edge.color;
              return (
                <path
                  key={edge.from + "-" + edge.parentIndex}
                  className="motion-safe:transition-opacity motion-safe:duration-150"
                  opacity={
                    highlight === null ||
                    highlight === color ||
                    highlight === graph.nodes[edge.from]!.color
                      ? 1
                      : 0.17
                  }
                  stroke={laneColor(color)}
                  strokeWidth={spacing < 6 ? 1 : dense ? 1.5 : 2.1}
                  fill="none"
                  d={
                    a === b
                      ? `M${a} ${start}V${end}`
                      : `M${a} ${start}C${a} ${start + bend * 0.8} ${b} ${start + bend * 0.2} ${b} ${start + bend}V${end}`
                  }
                />
              );
            })}
            {graph.nodes.map((node, i) => {
              const { tip, commitY, workY, branchY, agent, active } = positions[i]!;
              const { commit, changes, folded } = rows[i]!;
              const color = laneColor(node.color);
              const cx = x(node.lane);
              // A checkout may be behind a newer commit on this same lane.
              const workX =
                changes.length && incoming.has(i) ? cx - Math.min(inset - 5, spacing / 2) : cx;
              const provider = agent ? providers.get(agent.instance) : undefined;
              const radius = spacing < 6 ? 2.5 : dense ? 4 : 5;
              return (
                <g
                  key={commit.sha}
                  opacity={highlight === null || highlight === node.color ? 1 : 0.32}
                  className="motion-safe:transition-opacity motion-safe:duration-150"
                >
                  {tip && (
                    <path
                      d={
                        mobile ? `M${width} ${branchY}H${workX}V${workY}` : `M0 ${branchY}H${workX}`
                      }
                      stroke={color}
                      strokeOpacity=".48"
                      fill="none"
                    />
                  )}
                  {active && (
                    <circle
                      cx={workX}
                      cy={workY}
                      r={dense ? radius + 3 : changes.length ? 10 : 18}
                      fill={color}
                      fillOpacity=".32"
                      className="motion-safe:animate-pulse"
                    />
                  )}
                  {changes.length > 0 && (
                    <>
                      <path d={`M${workX} ${workY}H${width}`} stroke={color} opacity=".36" />
                      <path
                        d={`M${workX} ${workY}V${workY + 12}Q${workX} ${workY + 20} ${cx} ${commitY}`}
                        stroke={color}
                        strokeWidth="2"
                        fill="none"
                        strokeDasharray="3 4"
                      />
                      <circle cx={workX} cy={workY} r={radius} fill={color} />
                    </>
                  )}
                  {!folded && (
                    <>
                      <rect
                        x={cx}
                        y={commitY - 17}
                        width={width - cx}
                        height={34}
                        fill={color}
                        opacity={tip ? ".095" : ".045"}
                      />
                      <path
                        d={`M${width - 1} ${commitY - 17}v34`}
                        stroke={color}
                        strokeWidth="2"
                        opacity=".63"
                      />
                      {(agent || tip || node.parents.length > 1) && !dense ? (
                        <>
                          <circle
                            cx={cx}
                            cy={commitY}
                            r="12"
                            className="fill-popover"
                            stroke={color}
                            strokeWidth="2"
                          />
                          <foreignObject x={cx - 10} y={commitY - 10} width="20" height="20">
                            <div className="flex size-5 items-center justify-center">
                              {agent ? (
                                provider ? (
                                  <ProviderInstanceIcon
                                    driverKind={provider.driver}
                                    displayName={provider.displayName || agent.instance}
                                    size="compact"
                                    showBadge={false}
                                  />
                                ) : (
                                  <BotIcon className="size-3.5" />
                                )
                              ) : node.parents.length > 1 ? (
                                <PullRequestGlyph.merged className="size-3.5" />
                              ) : (
                                <span className="text-2xs font-semibold">
                                  {commit.author
                                    .trim()
                                    .split(/\s+/)
                                    .slice(0, 2)
                                    .map((word) => word[0])
                                    .join("")
                                    .toUpperCase()}
                                </span>
                              )}
                            </div>
                          </foreignObject>
                        </>
                      ) : (
                        <circle
                          cx={cx}
                          cy={commitY}
                          r={radius}
                          fill={color}
                          className="stroke-popover"
                          strokeWidth="1.5"
                        />
                      )}
                    </>
                  )}
                </g>
              );
            })}
          </svg>
          {rows.map(({ commit, changes, tips, folded }, i) => {
            const { tip, branchY, workY, commitY, agent, active } = positions[i]!;
            const node = graph.nodes[i]!;
            const color = laneColor(node.color);
            const left = `calc(${labelWidth} + ${width}px)`;
            const provider = agent ? providers.get(agent.instance) : undefined;
            const model =
              agent?.modelSource === "requested"
                ? gt`${{ model: agent.model }} (requested)`
                : agent?.model;
            const remote = tip?.ref.startsWith("refs/remotes/");
            const Icon = remote ? CloudIcon : GitBranchIcon;
            const name = tip ? branchName(tip.ref) : "";
            const other = tips.find((t) => t !== tip);
            const worker = active?.[0];
            const instance = worker?.runtime?.providerInstanceId ?? worker?.providerInstanceId;
            const workerName = instance && (providers.get(instance)?.displayName || instance);
            const linked = worker ? { threadId: worker.id, title: worker.title } : agent;
            const link = linked && (
              <SharedTooltipTrigger
                label={linked.title}
                render={
                  <button
                    type="button"
                    className="flex h-7 min-w-0 cursor-pointer items-center gap-2 truncate rounded px-2 text-xs text-foreground/75 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => openThread({ environmentId, threadId: linked.threadId })}
                  />
                }
              >
                {worker ? (
                  <WorkingDot />
                ) : (
                  <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{linked.title}</span>
                {worker && (
                  <span className="ml-auto max-w-[45%] shrink-0 truncate text-2xs font-medium text-success-foreground">
                    {workerName}
                    {active && active.length > 1 && ` +${active.length - 1}`}
                  </span>
                )}
              </SharedTooltipTrigger>
            );
            if (folded)
              return (
                <div
                  key={commit.sha}
                  style={{ left, top: commitY - 12 }}
                  className="absolute right-0 flex items-center gap-2 pl-1"
                >
                  <Button size="xs" variant="ghost-muted" onClick={toggle}>
                    <UnfoldVerticalIcon />
                    {gt`${{ count: folded }} commits`}
                  </Button>
                  <span className="h-px grow bg-border/60" />
                </div>
              );
            return (
              <div key={commit.sha} {...trace(node.color)} className="group">
                {tip && (
                  <div
                    className="absolute flex min-w-0 flex-col overflow-hidden rounded-lg"
                    style={{
                      top: branchY - 15,
                      left: mobile ? left : 0,
                      width: mobile ? undefined : labelWidth,
                      right: mobile ? 0 : undefined,
                      backgroundColor: `color-mix(in srgb, ${color} 7%, transparent)`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => choose(tip.ref, node.color)}
                      aria-pressed={tip === selected}
                      aria-label={`${remote ? gt`Remote` : gt`Local`} ${name}${mobile && worker ? ` · ${gt`Working`} · ${worker.title}` : ""}`}
                      className="flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left font-mono text-xs -outline-offset-2 transition-[filter] hover:brightness-125 focus-visible:outline-2 aria-pressed:ring-1 aria-pressed:ring-inset"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${color} 19%, transparent)`,
                        color: `color-mix(in srgb, ${color} 37%, var(--foreground))`,
                      }}
                    >
                      <Icon className="size-3.5 shrink-0" />
                      <span className="flex min-w-0 flex-1">
                        <MiddleTruncate value={name} tail={9} />
                      </span>
                      {mobile && worker && (
                        <>
                          <WorkingDot />
                          <span className="max-w-[35%] truncate font-sans text-2xs text-success-foreground">
                            {workerName}
                          </span>
                        </>
                      )}
                      {other && (mobile || linked) && <span>+{tips.length - 1}</span>}
                      {tip.merged === false && (
                        <span
                          role="img"
                          aria-label={gt`Unmerged`}
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                      )}
                    </button>
                    {!mobile &&
                      (link ||
                        (other && (
                          <button
                            type="button"
                            onClick={() => choose(other.ref, node.color)}
                            className="flex h-7 cursor-pointer items-center gap-2 px-2.5 text-xs text-foreground/75 hover:bg-foreground/5"
                          >
                            {other.ref.startsWith("refs/remotes/") ? (
                              <CloudIcon className="size-3.5 shrink-0" />
                            ) : (
                              <GitBranchIcon className="size-3.5 shrink-0" />
                            )}
                            <MiddleTruncate value={branchName(other.ref)} />
                            {tips.length > 2 && <span>+{tips.length - 2}</span>}
                          </button>
                        )))}
                  </div>
                )}
                {changes.length > 0 && (
                  <div
                    style={{ top: workY - 15, left }}
                    className="absolute right-0 flex h-[30px] items-center gap-3 overflow-hidden pl-3 text-xs"
                  >
                    <span className="hidden shrink-0 text-muted-foreground md:block">
                      <T>Working changes</T>
                    </span>
                    <div className="flex min-w-0 overflow-x-auto whitespace-nowrap [&>span]:flex-nowrap">
                      <ChangeLabels trees={changes} />
                    </div>
                  </div>
                )}
                <div
                  className="absolute right-0 flex h-[34px] items-center gap-2 rounded-r-md px-2 motion-safe:transition-colors group-hover:bg-foreground/[0.035] sm:px-3"
                  style={{ left, top: commitY - 17 }}
                >
                  <SharedTooltipTrigger
                    label={
                      <>
                        <div>{commit.subject}</div>
                        <code>{commit.sha}</code>
                        <div>
                          {commit.author} · {commit.committedAt}
                        </div>
                      </>
                    }
                    render={<span className="min-w-0 flex-1 truncate text-sm text-foreground/90" />}
                  >
                    {commit.subject}
                  </SharedTooltipTrigger>

                  <code className="hidden w-16 shrink-0 text-right text-2xs text-muted-foreground select-all lg:block">
                    {commit.sha.slice(0, 8)}
                  </code>
                  <span className="hidden w-14 shrink-0 text-right text-2xs text-muted-foreground tabular-nums md:block">
                    {new Date(commit.committedAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </div>
                <div
                  className="absolute right-0 flex min-w-0 items-center gap-1 px-2 text-xs text-muted-foreground sm:px-3"
                  style={{ top: commitY + 13, left }}
                >
                  {(!agent || attribution !== "agents") && (
                    <SharedTooltipTrigger
                      label={commit.author}
                      render={
                        <span
                          className={cn(
                            "flex h-6 min-w-0 shrink-0 items-center gap-1.5 text-foreground/75",
                            agent ? "max-w-[42%]" : "max-w-full",
                          )}
                        />
                      }
                    >
                      <UserRoundIcon className="size-3 shrink-0" />
                      <span className="truncate">{commit.author}</span>
                    </SharedTooltipTrigger>
                  )}
                  {agent && attribution === "both" && (
                    <span className="mx-1 h-3 shrink-0 border-l" />
                  )}
                  {agent && (
                    <SharedTooltipTrigger
                      label={`${provider?.displayName || agent.instance} · ${model} · ${agent.title}`}
                      render={
                        <button
                          type="button"
                          className="flex h-6 min-w-0 cursor-pointer items-center gap-1.5 hover:underline"
                          onClick={() => openThread({ environmentId, threadId: agent.threadId })}
                        />
                      }
                    >
                      {dense &&
                        (provider ? (
                          <ProviderInstanceIcon
                            driverKind={provider.driver}
                            displayName={provider.displayName || agent.instance}
                            size="compact"
                            showBadge={false}
                          />
                        ) : (
                          <BotIcon className="size-3.5" />
                        ))}
                      <span className="shrink-0 font-medium text-foreground/80">
                        {provider?.displayName || agent.instance}
                      </span>
                      <span className="truncate">
                        · {model}
                        {(!tip || mobile) && ` · ${agent.title}`}
                      </span>
                    </SharedTooltipTrigger>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {!rows.length && (
          <div className="p-6 text-sm text-muted-foreground">
            <T>No commits yet</T>
          </div>
        )}
      </div>
      {data.truncated && (
        <p className="shrink-0 border-t px-4 py-1.5 text-2xs text-muted-foreground">
          <T>Showing recent activity only. Select a branch to focus its history.</T>
        </p>
      )}
    </div>
  );
}
