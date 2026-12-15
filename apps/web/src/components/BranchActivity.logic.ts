import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { BranchActivity, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";

// A running thread belongs to its checkout, not every commit it has made.
export function workingBranches(
  data: BranchActivity,
  threads: readonly EnvironmentThreadShell[],
  environmentId: EnvironmentId,
  projectId: ProjectId | undefined,
  workspaceRoot: string | undefined,
) {
  const result = new Map<string, EnvironmentThreadShell[]>();
  if (!threads.length) return result;
  const paths = new Map(
    data.worktrees.map((tree) => [normalizeProjectPathForComparison(tree.path), tree]),
  );
  for (const thread of threads) {
    if (
      thread.environmentId !== environmentId ||
      thread.runtime?.status !== "running" ||
      thread.archivedAt ||
      thread.deletedAt ||
      thread.hasPendingApprovals ||
      thread.hasPendingUserInput ||
      thread.pendingSubagentRequest ||
      thread.blockedOnThreadWait
    )
      continue;
    const local = thread.projectId === projectId && workspaceRoot;
    const path = thread.worktreePath ?? local;
    const tree = path ? paths.get(normalizeProjectPathForComparison(path)) : undefined;
    // Prefer Git's current checkout over a stale branch name. A pinned repository
    // must not inherit a same-named branch from its owning project.
    const ref = tree
      ? tree.changes && tree.ref
      : local && thread.branch
        ? `refs/heads/${thread.branch}`
        : null;
    if (!ref) continue;
    const group = result.get(ref);
    if (group) group.push(thread);
    else result.set(ref, [thread]);
  }
  return result;
}

export function branchName(ref: string) {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

// Alternate warm and cool hues, including across the wrap from last to first.
// Repeat at different strengths in wide graphs. Hover uses the full numeric ID.
const palette = [
  "#4486dc",
  "#ff853c",
  "#8c6ae5",
  "#19b694",
  "#ed6475",
  "#249edc",
  "#f16b50",
  "#686fe3",
  "#35b477",
  "#b66ad7",
  "#16aabd",
  "#f57b58",
];
const tints = [96, 77, 89, 100, 83];

export function laneColor(index: number) {
  const tint = tints[Math.floor(index / palette.length) % tints.length];
  return `color-mix(in srgb, ${palette[index % palette.length]} ${tint}%, var(--foreground))`;
}

// Keep a lane until its next commit arrives. A merge can point into a lane
// already waiting for that same parent, so joining it must not allocate a copy.
export function commitGraph(
  commits: BranchActivity["commits"],
  refs: BranchActivity["refs"] = [],
  offset = 0,
) {
  // Ref order can differ from the visible columns. Assign hues by column and
  // rotate the whole palette when a focused branch moves to the first column.
  const colors = new Map<string, number>();
  const used = new Set<number>();
  const assign = (sha: string, lane: number) => {
    let color = offset + lane;
    while (used.has(color)) color += palette.length;
    used.add(color);
    colors.set(sha, color);
  };
  const lanes: (string | null)[] = [];
  const reserve = (sha: string) => {
    let lane = lanes.indexOf(sha);
    if (lane >= 0) return lane;
    lane = lanes.indexOf(null);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = sha;
    assign(sha, lane);
    return lane;
  };
  const nodes = commits.map((commit) => {
    const lane = reserve(commit.sha);
    const color = colors.get(commit.sha)!;
    lanes[lane] = null;
    const parents = commit.parents.map((sha, index) => {
      if (index === 0 && !lanes.includes(sha)) {
        lanes[lane] = sha;
        colors.set(sha, color);
      }
      return reserve(sha);
    });
    return { lane, parents, color };
  });
  // The sidebar also lists tips beyond the loaded history.
  for (const { sha } of refs) {
    if (!colors.has(sha)) assign(sha, used.size);
  }
  const positions = new Map(commits.map((commit, i) => [commit.sha, i]));
  const edges = commits.flatMap((commit, i) =>
    commit.parents.map((sha, index) => ({
      parentIndex: index,
      from: i,
      to: positions.get(sha) ?? commits.length,
      lane: nodes[i]!.lane,
      color: colors.get(sha)!,
      target: nodes[i]!.parents[index]!,
    })),
  );
  return { nodes, edges, colors, width: lanes.length };
}

// Fold only uninterrupted first-parent runs. Preserve every junction, named tip,
// checkout and attribution so that collapsing cannot hide a branch or its work.
export function historyRows(data: BranchActivity, compact: boolean) {
  function byCommit<T extends { sha: string }>(entries: readonly T[]) {
    const index = new Map<string, T[]>();
    for (const entry of entries) {
      const group = index.get(entry.sha);
      if (group) group.push(entry);
      else index.set(entry.sha, [entry]);
    }
    return index;
  }
  const tips = byCommit(data.refs);
  const changes = byCommit(
    data.worktrees.filter((tree) => !tree.changes || Object.values(tree.changes).some(Boolean)),
  );
  const children = new Map<string, number>();
  for (const commit of data.commits) {
    for (const parent of commit.parents) children.set(parent, (children.get(parent) ?? 0) + 1);
  }
  const foldable = (commit: BranchActivity["commits"][number]) =>
    !tips.has(commit.sha) &&
    !changes.has(commit.sha) &&
    !commit.agent &&
    commit.parents.length === 1 &&
    children.get(commit.sha) === 1;
  const rows = [];
  for (let i = 0; i < data.commits.length; i++) {
    const commit = data.commits[i]!;
    let last = i;
    if (compact && foldable(commit)) {
      while (
        last + 1 < data.commits.length &&
        data.commits[last]!.parents[0] === data.commits[last + 1]!.sha &&
        foldable(data.commits[last + 1]!)
      )
        last++;
    }
    const count = last - i + 1;
    const folded = count >= 4;
    rows.push({
      commit: folded ? { ...commit, parents: data.commits[last]!.parents } : commit,
      folded: folded ? count : 0,
      tips: tips.get(commit.sha) ?? [],
      changes: changes.get(commit.sha) ?? [],
    });
    if (folded) i = last;
  }
  return rows;
}

export function positionHistory(
  rows: ReturnType<typeof historyRows>,
  selected: BranchActivity["refs"][number] | undefined,
  showAgents: boolean,
  mobile: boolean,
  working?: ReturnType<typeof workingBranches>,
) {
  // The card header connects to the working copy, or directly to a clean tip.
  // Keep the commit and its outgoing edges below any uncommitted work.
  let height = 0;
  const positions = rows.map(({ commit, tips, changes, folded }) => {
    const tip =
      tips.find((t) => t === selected) ??
      tips.find((t) => working?.has(t.ref)) ??
      tips.find((t) => changes.some((tree) => tree.ref === t.ref)) ??
      tips[0];
    const agent = showAgents ? commit.agent : null;
    const top = height;
    const branchY = top + 24;
    const workY = branchY + (mobile && tip ? 34 : 0);
    const commitY = workY + (changes.length ? 40 : 0);
    const active = tip && working?.get(tip.ref);
    const cardHeight = tip && !mobile && (active || agent || tips.length > 1) ? 78 : 48;
    height += folded ? 40 : Math.max(cardHeight, commitY - top + 40);
    return { branchY, workY, commitY, tip, agent, active };
  });
  return { positions, height };
}
