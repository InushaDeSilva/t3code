import type { BranchActivity } from "@t3tools/contracts";

export function branchName(ref: string) {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

// Keep a lane until its next commit arrives. A merge can point into a lane
// already waiting for that same parent, so joining it must not allocate a copy.
export function commitGraph(commits: BranchActivity["commits"]) {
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
    lanes[lane] = null;
    const parents = commit.parents.map((sha, index) => {
      if (index === 0 && !lanes.includes(sha)) lanes[lane] = sha;
      return reserve(sha);
    });
    return { lane, parents };
  });
  const positions = new Map(commits.map((commit, i) => [commit.sha, i]));
  const edges = commits.flatMap((commit, i) =>
    commit.parents.map((sha, index) => ({
      from: i,
      to: positions.get(sha) ?? commits.length,
      lane: nodes[i]!.lane,
      target: nodes[i]!.parents[index]!,
    })),
  );
  return { nodes, edges, width: lanes.length };
}
