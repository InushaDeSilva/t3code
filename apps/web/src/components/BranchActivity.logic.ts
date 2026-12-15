import type { BranchActivity } from "@t3tools/contracts";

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
      from: i,
      to: positions.get(sha) ?? commits.length,
      lane: nodes[i]!.lane,
      color: colors.get(sha)!,
      target: nodes[i]!.parents[index]!,
    })),
  );
  return { nodes, edges, colors, width: lanes.length };
}
