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
  ChevronRightIcon,
} from "lucide-react";
import { useState } from "react";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentIdentities, useConnectedEnvironmentIds } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { serverEnvironment } from "~/state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { cn } from "~/lib/utils";
import { Dialog, DialogPopup, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Input } from "./ui/input";
import { branchName, commitGraph } from "./BranchActivity.logic";

interface Target {
  environmentId: EnvironmentId;
  cwd: string;
  projectId?: ProjectId | undefined;
}
type OpenThread = (ref: ScopedThreadRef) => void;

export default function BranchActivityDialog(
  props: Target & { threadRef?: ScopedThreadRef | null; onClose: () => void },
) {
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
  const openThread: OpenThread = (ref) => {
    props.onClose();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup className="h-[min(80dvh,50rem)] max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            <T>Branch activity</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Remote branches reflect the last fetch on each machine. Squash merges and cherry-picks
              can still appear unmerged.
            </T>
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto border-t">
          {targets.map((target, index) => (
            <Machine
              key={JSON.stringify([target.environmentId, target.cwd])}
              target={target}
              initial={index === 0}
              connected={connected.includes(target.environmentId)}
              label={
                environments.find((e) => e.environmentId === target.environmentId)?.label ??
                target.environmentId
              }
              openThread={openThread}
            />
          ))}
        </div>
      </DialogPopup>
    </Dialog>
  );
}

function Machine({
  target,
  initial,
  label,
  connected,
  openThread,
}: {
  target: Target;
  initial: boolean;
  label: string;
  connected: boolean;
  openThread: OpenThread;
}) {
  const { environmentId, cwd, projectId } = target;
  const [expanded, setExpanded] = useState(initial);
  const [focus, setFocus] = useState<string | null>(null);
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
          input: { cwd, ...(projectId ? { projectId } : {}), ...(focus ? { focus } : {}) },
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
    <section className="shrink-0 border-b">
      <div className="flex items-center gap-2 bg-muted/40 px-4 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left text-sm hover:bg-accent"
        >
          <ChevronRightIcon className={cn("size-4 shrink-0", expanded && "rotate-90")} />
          <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{label}</span>
          <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground md:block">
            {cwd}
          </span>
          <span className="ml-auto flex shrink-0 flex-wrap gap-2 text-xs">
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
                  className={dirty ? "text-warning" : "text-muted-foreground"}
                >{gt`${{ count: dirty }} dirty`}</span>
                {!!unavailable && <span>{gt`${{ count: unavailable }} unavailable`}</span>}
              </>
            )}
          </span>
        </button>
        {allowed && connected && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Refresh`}
            disabled={query.isPending}
            onClick={query.refresh}
          >
            <RefreshCwIcon />
          </Button>
        )}
      </div>
      {expanded &&
        (query.error ? (
          <p className="p-4 text-sm text-destructive">{query.error}</p>
        ) : (
          data && (
            <Repository
              data={data}
              environmentId={environmentId}
              focus={focus}
              setFocus={setFocus}
              search={search}
              setSearch={setSearch}
              pending={pending}
              setPending={setPending}
              openThread={openThread}
            />
          )
        ))}
    </section>
  );
}

const colors = ["#3985dd", "#ab64d9", "#229d85", "#d78232", "#df5e85", "#719633"];
const laneColor = (lane: number) => colors[lane % colors.length];
const rowHeight = 48;
const x = (lane: number) => lane * 13 + 12;
const y = (i: number) => rowHeight * i + rowHeight / 2;

function Repository({
  data,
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
  environmentId: EnvironmentId;
  focus: string | null;
  setFocus: (ref: string | null) => void;
  search: string;
  setSearch: (value: string) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
  openThread: OpenThread;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const labels = new Map(
    Object.entries(config?.settings.providerInstances ?? {}).map(([id, instance]) => [
      id,
      instance.displayName,
    ]),
  );
  const graph = commitGraph(data.commits);
  const refsBySha = new Map<string, string[]>();
  for (const tip of data.refs) {
    const names = refsBySha.get(tip.sha) ?? [];
    names.push(branchName(tip.ref));
    refsBySha.set(tip.sha, names);
  }
  const selected = data.refs.find((tip) => tip.ref === focus);
  const refs = data.refs.filter(
    (tip) =>
      (!pending || tip.merged === false) &&
      branchName(tip.ref).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const trees = data.worktrees.filter(
    (tree) => !tree.changes || Object.values(tree.changes).some(Boolean),
  );
  return (
    <div>
      {trees.length > 0 && (
        <div className="max-h-28 overflow-y-auto border-b px-5 py-2 text-xs">
          {trees.map((tree) => (
            <div key={tree.path} className="flex items-center gap-3 py-1">
              <span className="max-w-1/3 truncate font-mono">
                {tree.ref ? branchName(tree.ref) : tree.sha.slice(0, 8)}
              </span>
              <SharedTooltipTrigger
                render={<span className="min-w-0 flex-1 truncate text-muted-foreground" />}
                label={tree.path}
              >
                {tree.path}
              </SharedTooltipTrigger>
              <span className="text-warning">
                {tree.changes
                  ? [
                      tree.changes.staged && gt`Staged`,
                      tree.changes.unstaged && gt`Unstaged`,
                      tree.changes.untracked && gt`Untracked`,
                      tree.changes.truncated && gt`Partial`,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : gt`Unavailable`}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="grid md:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex max-h-48 min-w-0 flex-col border-b md:max-h-[48dvh] md:border-r md:border-b-0">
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
                variant={!pending ? "secondary" : "ghost"}
                size="xs"
                onClick={() => setPending(false)}
              >
                <T>All branches</T>
              </Button>
              {data.base && (
                <Button
                  variant={pending ? "secondary" : "ghost"}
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
              const name = branchName(tip.ref);
              return (
                <button
                  key={tip.ref}
                  type="button"
                  aria-pressed={selected === tip}
                  onClick={() => setFocus(selected === tip ? null : tip.ref)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent aria-pressed:bg-accent"
                >
                  <Icon
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-label={remote ? gt`Remote` : gt`Local`}
                  />
                  <SharedTooltipTrigger
                    render={<span className="flex-1 truncate" />}
                    label={tip.ref + " · " + tip.sha}
                  >
                    {name}
                  </SharedTooltipTrigger>
                  {!remote && !tip.upstream && (
                    <span className="text-3xs text-muted-foreground">{gt`No upstream`}</span>
                  )}
                  {tip.merged === false && (
                    <span
                      role="img"
                      aria-label={gt`Unmerged`}
                      className="size-1.5 shrink-0 rounded-full bg-warning"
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
        <div className="min-w-0">
          <div className="flex h-10 items-center gap-2 border-b px-4 text-xs">
            {selected ? (
              <Button size="xs" variant="outline" onClick={() => setFocus(null)}>
                <T>All branches</T>
              </Button>
            ) : null}
            <strong className="truncate">
              {selected ? branchName(selected.ref) : gt`Commit history`}
            </strong>
            <span className="ml-auto truncate text-muted-foreground">
              {data.base ? gt`Base · ${{ branch: branchName(data.base) }}` : gt`No default branch`}
            </span>
          </div>
          <div className="max-h-[calc(48dvh-2.5rem)] overflow-auto">
            <div className="relative w-full" style={{ minWidth: x(graph.width) + 330 }}>
              <svg
                aria-hidden
                className="absolute top-0 left-0"
                width={x(graph.width)}
                height={data.commits.length * rowHeight}
              >
                {graph.edges.map((edge) => (
                  <path
                    key={edge.from + "-" + edge.to}
                    stroke={laneColor(edge.target)}
                    strokeWidth={1.7}
                    fill="none"
                    d={`M${x(edge.lane)} ${y(edge.from)} C${x(edge.lane)} ${y(edge.from) + 15} ${x(edge.target)} ${y(edge.from) + 9} ${x(edge.target)} ${y(edge.from) + 24} V${y(edge.to)}`}
                  />
                ))}
                {graph.nodes.map((node, i) => (
                  <circle
                    key={data.commits[i]!.sha}
                    cx={x(node.lane)}
                    cy={y(i)}
                    r={4.5}
                    fill={laneColor(node.lane)}
                    className="stroke-popover"
                    strokeWidth={1.5}
                  />
                ))}
              </svg>
              {data.commits.map((commit) => {
                const agent = commit.agent;
                const names = refsBySha.get(commit.sha)?.join(", ");
                return (
                  <div
                    key={commit.sha}
                    className="flex items-center gap-3 border-b border-border/50 pr-4 text-xs"
                    style={{ height: rowHeight, paddingLeft: x(graph.width) }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {names && (
                          <span className="max-w-2/5 truncate rounded bg-primary/10 px-1.5 py-0.5 text-2xs text-primary">
                            {names}
                          </span>
                        )}
                        <SharedTooltipTrigger
                          render={<span className="truncate font-medium" />}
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
                      </div>
                      <div className="mt-0.5 flex gap-2 text-2xs text-muted-foreground">
                        <span className="truncate">{commit.author}</span>
                        {agent && (
                          <button
                            className="flex min-w-0 items-center gap-1 hover:underline"
                            type="button"
                            onClick={() => openThread({ environmentId, threadId: agent.threadId })}
                          >
                            <BotIcon className="size-3 shrink-0" />
                            <span className="truncate">
                              {labels.get(agent.instance) || agent.instance} · {agent.model} ·{" "}
                              {agent.title}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-right text-2xs text-muted-foreground">
                      <code className="select-all">{commit.sha.slice(0, 8)}</code>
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
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          <T>Showing recent activity only. Select a branch to focus its history.</T>
        </p>
      )}
    </div>
  );
}
