import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { EventId, ProjectId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
import * as ReviewService from "./ReviewService.ts";

function layer(input: {
  readonly workspaceRoot: string;
  readonly baseDir: string;
  readonly detectCalls?: Array<{ readonly cwd: string }>;
  readonly worktreesDirectory?: string;
  readonly previousWorktreesDirectories?: ReadonlyArray<string>;
  readonly projectRoots?: ReadonlyArray<string> | "unavailable";
  /** Tracked by the first project. */
  readonly trackedFolders?: ReadonlyArray<string>;
  readonly threadWorktrees?: ReadonlyArray<{ worktreePath: string; deleted?: boolean }>;
}) {
  const projectRoots = input.projectRoots ?? [];
  const sqlite = SqlitePersistence.layerMemory;
  const projectStore =
    projectRoots === "unavailable"
      ? Layer.effect(
          ProjectStore.ProjectStoreV2,
          Effect.map(ProjectStore.ProjectStoreV2, (store) =>
            ProjectStore.ProjectStoreV2.of({
              ...store,
              listShells: () =>
                Effect.fail(
                  new ProjectStore.ProjectStoreV2Error({ operation: "list", cause: "offline" }),
                ),
            }),
          ),
        ).pipe(Layer.provide(ProjectStore.layer), Layer.provide(sqlite))
      : Layer.effectDiscard(
          Effect.gen(function* () {
            const projects = yield* ProjectStore.ProjectStoreV2;
            for (const [index, root] of projectRoots.entries()) {
              const id = ProjectId.make(`project-${index}`);
              yield* projects.apply({
                aggregateKind: "project",
                aggregateId: id,
                sequence: 1,
                eventId: EventId.make(`event-review-project-${index}`),
                type: "project.created",
                occurredAt: "2026-01-01T00:00:00.000Z",
                commandId: null,
                causationEventId: null,
                correlationId: null,
                metadata: {},
                payload: {
                  projectId: id,
                  title: `Project ${index}`,
                  workspaceRoot: root,
                  ...(index === 0 && input.trackedFolders !== undefined
                    ? {
                        trackedFolders: input.trackedFolders.map((path) => ({
                          path,
                          name: path,
                        })),
                      }
                    : {}),
                  defaultModelSelection: null,
                  scripts: [],
                  createdAt: "2026-01-01T00:00:00.000Z",
                  updatedAt: "2026-01-01T00:00:00.000Z",
                },
              });
            }
          }),
        ).pipe(Layer.provideMerge(ProjectStore.layer), Layer.provide(sqlite));
  const serverConfig = ServerConfig.layerTest(input.workspaceRoot, input.baseDir);
  const gitDriver = GitVcsDriver.layer.pipe(
    Layer.provide(serverConfig),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
  return ReviewService.layer.pipe(
    Layer.provide(RepositoryIdentityResolver.layer),
    Layer.provide(KnownWorkspaces.layer),
    Layer.provideMerge(
      Layer.effectDiscard(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          for (const [index, thread] of (input.threadWorktrees ?? []).entries()) {
            yield* sql`
              INSERT INTO orchestration_v2_projection_threads (
                thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
                created_at, updated_at, deleted_at, payload_json
              ) VALUES (
                ${`thread-${index}`}, 'project-0', 'Thread', 'codex', 'full-access', 'default',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
                ${thread.deleted ? "2026-01-02T00:00:00.000Z" : null},
                ${JSON.stringify({ worktreePath: thread.worktreePath })}
              )
            `;
          }
        }),
      ).pipe(Layer.provideMerge(sqlite)),
    ),
    Layer.provide(projectStore),
    Layer.provide(
      Layer.succeed(
        VcsDriverRegistry.VcsDriverRegistry,
        VcsDriverRegistry.VcsDriverRegistry.of({
          get: () => Effect.die("unexpected VCS registry get"),
          resolve: () => Effect.die("unexpected VCS registry resolve"),
          detect: (request) =>
            Effect.sync(() => {
              input.detectCalls?.push({ cwd: request.cwd });
              return null;
            }),
        }),
      ),
    ),
    Layer.provide(gitDriver),
    Layer.provide(
      ServerSettings.ServerSettingsService.layerTest({
        worktreesDirectory: input.worktreesDirectory ?? "",
        previousWorktreesDirectories: [...(input.previousWorktreesDirectories ?? [])],
      }),
    ),
    Layer.provide(serverConfig),
    Layer.provideMerge(NodeServices.layer),
  );
}

describe("ReviewService", () => {
  it.effect("reports pending changes before the first commit without inventing a base", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-unborn-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-unborn-state-" });
      yield* Effect.gen(function* () {
        const git = yield* GitVcsDriver.GitVcsDriver;
        const run = (...args: string[]) =>
          git.execute({ cwd: workspaceRoot, operation: "test.graph", args });
        yield* run("init", "-b", "trunk");
        yield* fs.writeFileString(`${workspaceRoot}/tracked.txt`, "staged");
        yield* run("add", "tracked.txt");
        yield* fs.writeFileString(`${workspaceRoot}/tracked.txt`, "also changed");
        yield* fs.writeFileString(`${workspaceRoot}/new file.txt`, "untracked");
      }).pipe(
        Effect.provide(
          GitVcsDriver.layer.pipe(
            Layer.provide(ServerConfig.layerTest(workspaceRoot, baseDir)),
            Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          ),
        ),
      );
      const activity = yield* Effect.gen(function* () {
        const service = yield* ReviewService.ReviewService;
        return yield* service.branchActivity({ cwd: workspaceRoot });
      }).pipe(Effect.provide(layer({ workspaceRoot, baseDir })));
      assert.strictEqual(activity.base, null);
      assert.deepStrictEqual(activity.refs, []);
      assert.deepStrictEqual(activity.commits, []);
      assert.deepStrictEqual(activity.worktrees[0]?.changes, {
        staged: true,
        unstaged: true,
        untracked: true,
        truncated: false,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );
  it.effect(
    "compares local and remote tips to the remote default and keeps both merge parents",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-" });
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-state-" });
        yield* Effect.gen(function* () {
          const git = yield* GitVcsDriver.GitVcsDriver;
          const run = (...args: string[]) =>
            git.execute({
              cwd: workspaceRoot,
              operation: "test.graph",
              args: ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
            });
          yield* run("init", "-b", "trunk");
          yield* run("commit", "--allow-empty", "-m", "base");
          yield* run("update-ref", "refs/remotes/origin/trunk", "HEAD");
          yield* run("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
          yield* run("checkout", "-b", "agent");
          yield* run("commit", "--allow-empty", "-m", "work");
          yield* run("checkout", "trunk");
          yield* run("merge", "--no-ff", "agent", "-m", "merge");
          yield* run("update-ref", "refs/t3/checkpoint", "HEAD");
        }).pipe(
          Effect.provide(
            GitVcsDriver.layer.pipe(
              Layer.provide(ServerConfig.layerTest(workspaceRoot, baseDir)),
              Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
            ),
          ),
        );
        yield* Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          const sql = yield* SqlClient.SqlClient;
          const agentCommit = (yield* service.branchActivity({ cwd: workspaceRoot })).commits.find(
            (c) => c.subject === "work",
          )!;
          yield* sql`INSERT INTO orchestration_v2_projection_runs
            (run_id,thread_id,ordinal,provider,provider_instance_id,status,requested_at,payload_json)
            VALUES ('run','thread-0',1,'codex','codex-second','completed','2026-01-01T00:00:00Z','{"modelSelection":{"model":"requested"}}')`;
          yield* sql`INSERT INTO orchestration_v2_projection_provider_turns
            (provider_turn_id,thread_id,provider_thread_id,node_id,ordinal,status,payload_json)
            VALUES ('turn','thread-0','provider-thread','node',1,'completed','{"model":"executed"}')`;
          const output = `[agent ${agentCommit.sha.slice(0, 8)}] work`;
          yield* sql`INSERT INTO orchestration_v2_projection_turn_items
            (turn_item_id,thread_id,run_id,provider_turn_id,ordinal,type,status,updated_at,payload_json)
            VALUES ('item','thread-0','run','turn',1,'command_execution','completed','2026-01-01T00:00:00Z',
            ${JSON.stringify({ input: "git commit -m work", output })})`;
          const result = yield* service.branchActivity({
            cwd: workspaceRoot,
            projectId: ProjectId.make("project-0"),
          });
          assert.deepStrictEqual(result.commits.find((c) => c.sha === agentCommit.sha)?.agent, {
            threadId: "thread-0",
            title: "Thread",
            instance: "codex-second",
            model: "executed",
            modelSource: "reported",
          });
          yield* sql`UPDATE orchestration_v2_projection_provider_turns SET payload_json = '{}' WHERE provider_turn_id = 'turn'`;
          const fallback = yield* service.branchActivity({
            cwd: workspaceRoot,
            projectId: ProjectId.make("project-0"),
          });
          const agent = fallback.commits.find((c) => c.sha === agentCommit.sha)?.agent;
          assert.strictEqual(agent?.model, "requested");
          assert.strictEqual(agent?.modelSource, "requested");
          // A matching SHA in a failed command is not evidence that the agent committed it.
          yield* sql`UPDATE orchestration_v2_projection_turn_items
            SET payload_json = json_set(payload_json, '$.exitCode', 1) WHERE turn_item_id = 'item'`;
          const failed = yield* service.branchActivity({
            cwd: workspaceRoot,
            projectId: ProjectId.make("project-0"),
          });
          assert.strictEqual(failed.commits.find((c) => c.sha === agentCommit.sha)?.agent, null);
          assert.strictEqual(result.commits[0]?.agent, null);
          assert.strictEqual(result.base, "refs/remotes/origin/trunk");
          assert.strictEqual(result.refs.length, 3);
          assert.strictEqual(
            result.refs.find((tip) => tip.ref === "refs/heads/agent")?.merged,
            false,
          );
          assert.strictEqual(result.commits[0]?.parents.length, 2);
          const branch = yield* service.branchActivity({
            cwd: workspaceRoot,
            focus: "refs/heads/agent",
          });
          assert.strictEqual(branch.commits[0]?.agent, null);
          assert.deepStrictEqual(
            branch.commits.map((c) => c.subject),
            ["work", "base"],
          );
        }).pipe(
          Effect.provide(
            layer({ workspaceRoot, baseDir, threadWorktrees: [{ worktreePath: workspaceRoot }] }),
          ),
        );
      }).pipe(Effect.provide(NodeServices.layer)),
  );
  it.effect("rejects diff preview cwd outside the configured workspace roots", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const outsideRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const detectCalls: Array<{ readonly cwd: string }> = [];

      const error = yield* Effect.gen(function* () {
        const review = yield* ReviewService.ReviewService;
        return yield* review.getDiffPreview({ cwd: outsideRoot }).pipe(Effect.flip);
      }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, detectCalls })));

      assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      assert.strictEqual(error.operation, "ReviewService.getDiffPreview");
      assert.match(
        "detail" in error ? error.detail : "",
        /must stay within the configured workspace root/,
      );
      assert.deepStrictEqual(detectCalls, []);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "allows previous custom worktree locations but never a filesystem root",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
        const previous = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-old-worktrees-" });
        const outsideRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });

        const result = yield* Effect.gen(function* () {
          const review = yield* ReviewService.ReviewService;
          return yield* review.getDiffPreview({ cwd: previous });
        }).pipe(
          Effect.provide(
            layer({
              workspaceRoot,
              baseDir,
              worktreesDirectory: "/",
              previousWorktreesDirectories: [previous],
            }),
          ),
        );
        assert.strictEqual(result.cwd, previous);

        const rootLink = `${baseDir}/root-link`;
        yield* fs.symlink("/", rootLink);
        for (const worktreesDirectory of ["/", rootLink]) {
          const error = yield* Effect.gen(function* () {
            const review = yield* ReviewService.ReviewService;
            return yield* review.getDiffPreview({ cwd: outsideRoot }).pipe(Effect.flip);
          }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, worktreesDirectory })));
          assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
        }
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows registered project roots outside the server cwd", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const projectRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const projectChild = `${projectRoot}/packages/app`;
      yield* fs.makeDirectory(projectChild, { recursive: true });
      const sibling = `${projectRoot}-sibling`;
      yield* fs.makeDirectory(sibling);
      yield* Effect.addFinalizer(() => fs.remove(sibling, { recursive: true }).pipe(Effect.ignore));

      const review = (cwd: string, projectRoots: ReadonlyArray<string> | "unavailable") =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, projectRoots })));

      assert.strictEqual((yield* review(projectRoot, [projectRoot])).cwd, projectRoot);
      assert.strictEqual((yield* review(projectChild, [projectRoot])).cwd, projectChild);
      const dottedChild = `${projectRoot}/..feature`;
      yield* fs.makeDirectory(dottedChild);
      assert.strictEqual((yield* review(dottedChild, [projectRoot])).cwd, dottedChild);
      for (const [cwd, projectRoots] of [
        [sibling, [projectRoot]],
        [projectRoot, []],
        [projectRoot, "unavailable"],
      ] as const) {
        const error = yield* review(cwd, projectRoots).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows a project's tracked folders outside the project folder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const projectRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-tracked-" });
      const repository = `${outside}/api`;
      const nested = `${repository}/src`;
      const untracked = `${outside}/web`;
      const linked = `${outside}/api-link`;
      const missing = `${outside}/gone`;
      yield* fs.makeDirectory(nested, { recursive: true });
      yield* fs.makeDirectory(untracked);
      yield* fs.symlink(repository, linked);

      const review = (
        cwd: string,
        trackedFolders: ReadonlyArray<string>,
        projectRoots: ReadonlyArray<string> = [projectRoot],
      ) =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, projectRoots, trackedFolders })));

      assert.strictEqual((yield* review(repository, [repository])).cwd, repository);
      assert.strictEqual((yield* review(nested, [repository])).cwd, nested);
      // Tracked under a symlink's name, reached by the real path, and the reverse.
      assert.strictEqual((yield* review(repository, [linked])).cwd, repository);
      assert.strictEqual((yield* review(linked, [repository])).cwd, linked);
      // A tracked folder that is gone stays known, as a missing project folder does.
      assert.strictEqual((yield* review(missing, [missing])).cwd, missing);
      for (const [cwd, trackedFolders, projectRoots] of [
        [untracked, [repository], [projectRoot]],
        [outside, [repository], [projectRoot]],
        [repository, [], [projectRoot]],
        // A deleted project is no longer listed, and its tracked folders go with it.
        [repository, [repository], []],
      ] as const) {
        const error = yield* review(cwd, trackedFolders, projectRoots).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows the worktree a thread is bound to, and nothing else outside the project", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const project = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const worktreesParent = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-worktrees-" });
      const bound = `${worktreesParent}/bound`;
      const deleted = `${worktreesParent}/deleted`;
      const unbound = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-unbound-" });
      const claimed = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-claimed-" });

      yield* Effect.gen(function* () {
        const git = yield* GitVcsDriver.GitVcsDriver;
        const run = (...args: ReadonlyArray<string>) =>
          git.execute({ operation: "ReviewService.test.git", cwd: project, args });
        yield* run("init", "-b", "main");
        yield* run(
          "-c",
          "user.name=ReviewService",
          "-c",
          "user.email=review@example.test",
          "commit",
          "--allow-empty",
          "-m",
          "init",
        );
        yield* run("worktree", "add", "--detach", bound);
        yield* run("worktree", "add", "--detach", deleted);
      }).pipe(
        Effect.provide(
          GitVcsDriver.layer.pipe(
            Layer.provide(ServerConfig.layerTest(workspaceRoot, baseDir)),
            Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          ),
        ),
      );
      yield* fs.makeDirectory(`${bound}/sub`);
      yield* fs.writeFileString(`${bound}/new.txt`, "pending");
      yield* Effect.gen(function* () {
        const service = yield* ReviewService.ReviewService;
        const activity = yield* service.branchActivity({ cwd: project });
        assert.strictEqual(activity.commits.length, 1);
        assert.strictEqual(activity.worktrees.length, 3);
        assert.strictEqual(
          activity.worktrees.find((tree) => tree.path.endsWith("bound"))?.changes?.untracked,
          true,
        );
        assert.strictEqual(
          activity.worktrees.find((tree) => tree.path.endsWith("deleted"))?.changes,
          null,
        );
        const denied = yield* service.branchActivity({ cwd: unbound }).pipe(Effect.flip);
        assert.strictEqual(denied._tag, "VcsRepositoryDetectionError");
      }).pipe(
        Effect.provide(
          layer({
            workspaceRoot,
            baseDir,
            projectRoots: [project],
            threadWorktrees: [{ worktreePath: bound }],
          }),
        ),
      );

      const review = (cwd: string) =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(
          Effect.provide(
            layer({
              workspaceRoot,
              baseDir,
              projectRoots: [project],
              threadWorktrees: [
                { worktreePath: bound },
                { worktreePath: claimed },
                { worktreePath: deleted, deleted: true },
                { worktreePath: "t3-review-relative" },
                { worktreePath: "/" },
              ],
            }),
          ),
        );

      for (const cwd of [bound, `${bound}/sub`]) {
        assert.strictEqual((yield* review(cwd)).cwd, cwd);
      }
      for (const cwd of [deleted, unbound, claimed, `${process.cwd()}/t3-review-relative`]) {
        const error = yield* review(cwd).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
