import type { BranchActivity, BranchActivityInput, ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

type Commit = BranchActivity["commits"][number];
type Agent = NonNullable<Commit["agent"]>;
const MAX_COMMITS = 200;
const MAX_REFS = 500;
const MAX_WORKTREES = 100;

// Bound the indexed read per thread before looking at command output. A long-running
// thread must not turn opening the graph into a scan of the entire transcript.
const readAgents = Effect.fn("BranchActivity.readAgents")(function* (
  projectId: ProjectId,
  commits: readonly Omit<Commit, "agent">[],
) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<Agent & { readonly output: string; readonly command: string }>`
    WITH recent AS (
      SELECT thread_id, title FROM orchestration_v2_projection_threads
      WHERE project_id = ${projectId} AND deleted_at IS NULL
      ORDER BY updated_at DESC LIMIT 128
    )
    SELECT t.thread_id AS threadId, t.title, r.provider_instance_id AS instance,
      coalesce(nullif(trim(json_extract(pt.payload_json, '$.model')), ''), json_extract(r.payload_json, '$.modelSelection.model')) AS model,
      CASE WHEN nullif(trim(json_extract(pt.payload_json, '$.model')), '') IS NULL
        THEN 'requested' ELSE 'reported' END AS modelSource,
      substr(json_extract(i.payload_json, '$.input'), 1, 4096) AS command,
      substr(json_extract(i.payload_json, '$.output'), 1, 4096) AS output
    FROM recent t
    JOIN orchestration_v2_projection_turn_items i ON i.rowid IN (
      SELECT rowid FROM orchestration_v2_projection_turn_items
      WHERE thread_id = t.thread_id ORDER BY ordinal DESC LIMIT 80
    )
    JOIN orchestration_v2_projection_runs r ON r.run_id = i.run_id AND r.thread_id = t.thread_id
    LEFT JOIN orchestration_v2_projection_provider_turns pt
      ON pt.provider_turn_id = i.provider_turn_id AND pt.thread_id = t.thread_id
    WHERE i.type = 'command_execution' AND i.status = 'completed'
      AND coalesce(json_extract(i.payload_json, '$.exitCode'), 0) = 0
      AND json_extract(i.payload_json, '$.input') LIKE '%git%commit%'
      AND json_extract(i.payload_json, '$.output') IS NOT NULL
    LIMIT 512
  `;
  const agents = new Map<string, Agent | null>();
  for (const row of rows) {
    if (
      !row.model ||
      !row.instance ||
      !/(?:^|[\s;&|])git(?:\.exe)?\s+(?:(?:-C|-c)\s+(?:"[^"]+"|'[^']+'|\S+)\s+)*commit\b/i.test(
        row.command,
      )
    )
      continue;
    for (const match of row.output.matchAll(/^\[[^\]\r\n]+ ([a-f0-9]{7,64})\] ([^\r\n]+)/gm)) {
      const matches = commits.filter(
        (c) => c.sha.startsWith(match[1]!) && c.subject === match[2]!.slice(0, 300),
      );
      if (matches.length !== 1) continue;
      const sha = matches[0]!.sha;
      const { threadId, title, instance, model, modelSource } = row;
      const previous = agents.get(sha);
      agents.set(
        sha,
        previous === undefined ||
          (previous?.threadId === threadId &&
            previous.instance === instance &&
            previous.model === model)
          ? {
              threadId,
              title,
              instance,
              model,
              modelSource: previous?.modelSource === "reported" ? "reported" : modelSource,
            }
          : null,
      );
    }
  }
  return agents;
});

export const readBranchActivity = Effect.fn("ReviewService.branchActivity")(function* (
  input: BranchActivityInput,
  canRead: (path: string) => Effect.Effect<boolean>,
) {
  const git = yield* GitVcsDriver.GitVcsDriver;
  const run = (args: string[], options: Partial<GitVcsDriver.ExecuteGitInput> = {}) =>
    git.execute({
      operation: "ReviewService.branchActivity",
      cwd: input.cwd,
      args: ["--no-optional-locks", ...args],
      maxOutputBytes: 1024 * 1024,
      timeoutMs: 15_000,
      ...options,
    });
  // Taking the first N merged refs under the same total ordering covers
  // every merged member of the first N refs, even with tied commit dates.
  const refWindow = ["--sort=refname", "--sort=-committerdate", `--count=${MAX_REFS + 1}`];
  const [branches, checkouts, defaults] = yield* Effect.all(
    [
      run([
        "for-each-ref",
        ...refWindow,
        "--format=%(refname)%00%(objectname)%00%(upstream)%00%(symref)",
        "refs/heads",
        "refs/remotes",
      ]),
      run(["worktree", "list", "--porcelain", "-z"]),
      run([
        "for-each-ref",
        "--format=%(refname)%00%(objectname)%00%(symref)",
        "refs/remotes/*/HEAD",
        "refs/remotes/origin/[m]ain",
        "refs/remotes/origin/[m]aster",
        "refs/heads/[m]ain",
        "refs/heads/[m]aster",
      ]),
    ],
    { concurrency: 2 },
  );
  const records = branches.stdout
    .trimEnd()
    .split("\n")
    .map((line) => line.split("\0"));
  const branchRefs = records.flatMap(([ref, sha, upstream, symref]) =>
    ref && sha && !symref ? [{ ref, sha, upstream: upstream || null }] : [],
  );
  const tips = branchRefs.slice(0, MAX_REFS);
  // A symbolic remote HEAD supplies both the advertised name and its SHA,
  // even when the default branch is older than the entire display window.
  const candidates = new Map(
    defaults.stdout
      .trimEnd()
      .split("\n")
      .flatMap((line) => {
        const [ref, sha, symref] = line.split("\0");
        return ref && sha ? [[ref, { ref: symref || ref, sha }] as const] : [];
      }),
  );
  const baseRef =
    candidates.get("refs/remotes/origin/HEAD") ??
    [...candidates].find(([name, tip]) => name.endsWith("/HEAD") && tip.ref !== name)?.[1] ??
    candidates.get("refs/remotes/origin/main") ??
    candidates.get("refs/remotes/origin/master") ??
    candidates.get("refs/heads/main") ??
    candidates.get("refs/heads/master");
  const trees = checkouts.stdout.split("\0\0").flatMap((record) => {
    const [header, ...fields] = record.split("\0");
    if (!header?.startsWith("worktree ") || fields.includes("bare")) return [];
    return [
      {
        path: header.slice(9),
        sha: fields.find((f) => f.startsWith("HEAD "))?.slice(5) ?? "",
        ref: fields.find((f) => f.startsWith("branch "))?.slice(7) ?? null,
      },
    ];
  });
  const visibleTrees = trees.slice(0, MAX_WORKTREES);
  const focused = tips.find((tip) => tip.ref === input.focus);
  const starts = new Set(
    focused
      ? [focused.sha]
      : [...tips, ...visibleTrees]
          .map((tip) => tip.sha)
          .filter((sha) => /^[a-f0-9]{40,64}$/.test(sha) && !/^0+$/.test(sha)),
  );
  const [mergedResult, history, worktrees] = yield* Effect.all(
    [
      baseRef
        ? run([
            "for-each-ref",
            ...refWindow,
            `--merged=${baseRef.sha}`,
            "--format=%(objectname)",
            "refs/heads",
            "refs/remotes",
          ])
        : Effect.succeed(null),
      starts.size
        ? run(
            [
              "log",
              "--stdin",
              "--topo-order",
              "--no-show-signature",
              "--no-notes",
              "-z",
              "--format=%H%x00%P%x00%an%x00%cI%x00%s",
              `--max-count=${MAX_COMMITS + 1}`,
            ],
            { stdin: [...starts].join("\n") + "\n", appendTruncationMarker: true },
          )
        : Effect.succeed(null),
      Effect.forEach(
        visibleTrees,
        (tree) =>
          Effect.gen(function* () {
            if (!(yield* canRead(tree.path))) return { ...tree, changes: null };
            const status = yield* run(
              ["status", "--porcelain=v1", "--no-renames", "--untracked-files=normal", "-z"],
              {
                cwd: tree.path,
                maxOutputBytes: 64 * 1024,
                appendTruncationMarker: true,
                stopAtOutputLimit: true,
              },
            ).pipe(Effect.orElseSucceed(() => null));
            if (!status) return { ...tree, changes: null };
            const entries = status.stdout.split("\0").slice(0, -1);
            return {
              ...tree,
              changes: {
                staged: entries.some((s) => s[0] !== " " && s[0] !== "?"),
                unstaged: entries.some((s) => s[1] !== " " && s[1] !== "?"),
                untracked: entries.some((s) => s.startsWith("??")),
                truncated: status.stdoutTruncated,
              },
            };
          }),
        { concurrency: 4 },
      ),
    ],
    { concurrency: 3 },
  );
  const merged = mergedResult ? new Set(mergedResult.stdout.split("\n")) : null;
  const fields = history?.stdout.split("\0") ?? [];
  const commits: Omit<Commit, "agent">[] = [];
  for (let i = 0; i + 5 < fields.length && commits.length < MAX_COMMITS; i += 5) {
    commits.push({
      sha: fields[i]!,
      parents: fields[i + 1]!.split(" ").filter(Boolean),
      author: fields[i + 2]!.slice(0, 160),
      committedAt: fields[i + 3]!,
      subject: fields[i + 4]!.slice(0, 300),
    });
  }
  const agents =
    input.projectId && commits.length
      ? yield* readAgents(input.projectId, commits).pipe(
          Effect.orElseSucceed(() => new Map<string, Agent>()),
        )
      : null;
  return {
    base: baseRef?.ref ?? null,
    refs: tips.map((tip) => ({ ...tip, merged: merged?.has(tip.sha) ?? null })),
    worktrees,
    commits: commits.map((c) => ({ ...c, agent: agents?.get(c.sha) ?? null })),
    truncated:
      records.length > MAX_REFS ||
      trees.length > MAX_WORKTREES ||
      fields.length > MAX_COMMITS * 5 + 1 ||
      !!history?.stdoutTruncated,
  } satisfies BranchActivity;
});
