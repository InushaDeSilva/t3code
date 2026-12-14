import type { BranchActivity } from "@t3tools/contracts";

export function branchName(ref: string) {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

// Keep a lane until its next commit arrives. A merge can point into a lane
// already waiting for that same parent, so joining it must not allocate a copy.
export function commitGraph(commits: BranchActivity["commits"], refs: BranchActivity["refs"] = []) {
  // Reserve colors by tip so switching to a single branch keeps its color even
  // when its position changes. A freed column can then host a different branch.
  const colors = new Map<string, number>();
  for (const { sha } of refs) {
    if (!colors.has(sha)) colors.set(sha, colors.size);
  }
  let nextColor = colors.size;
  const colorFor = (sha: string, inherited?: number) => {
    const color = colors.get(sha) ?? inherited ?? nextColor++;
    colors.set(sha, color);
    return color;
  };
  const lanes: (string | null)[] = [];
  const reserve = (sha: string) => {
    let lane = lanes.indexOf(sha);
    if (lane >= 0) return lane;
    lane = lanes.indexOf(null);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = sha;
    return lane;
  };
  const nodes = commits.map((commit) => {
    const lane = reserve(commit.sha);
    const color = colorFor(commit.sha);
    lanes[lane] = null;
    const parents = commit.parents.map((sha, index) => {
      if (index === 0 && !lanes.includes(sha)) lanes[lane] = sha;
      colorFor(sha, index === 0 ? color : undefined);
      return reserve(sha);
    });
    return { lane, parents, color };
  });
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
