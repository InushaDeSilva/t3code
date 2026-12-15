import {
  DEFAULT_SPACES_DOCUMENT,
  EnvironmentId,
  ProjectId,
  SourceControlProviderKind,
  type RepositoryIdentity,
  type Space,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  canonicalSpaceProjectKeyForProject,
  countSpaceProjects,
  createSpace,
  cycleSpaceId,
  deleteSpace,
  isProjectGroupInSpace,
  isProjectInSpace,
  reconcileSpacesAcrossEnvironments,
  reorderSpaces,
  resolveRouteRevealSpace,
  resolveSpaceScope,
  setProjectGroupMembershipInSpace,
  spaceNameError,
  type SpaceProjectGroupLike,
  type SpaceProjectLike,
} from "./spaces.ts";

const macEnv = EnvironmentId.make("env-mac");
const winEnv = EnvironmentId.make("env-win");
const sharedEnv = EnvironmentId.make("env-shared");

const acmeApiRepo: RepositoryIdentity = {
  canonicalKey: "github.com/acme/api",
  rootPath: "/Users/dev/acme-api",
  displayName: "acme/api",
  provider: SourceControlProviderKind.make("github"),
  owner: "acme",
  name: "api",
  locator: {
    source: "git-remote",
    remoteName: "origin",
    remoteUrl: "https://github.com/acme/api.git",
  },
};

const acmeApiWinRepo: RepositoryIdentity = {
  ...acmeApiRepo,
  rootPath: "C:\\dev\\acme-api",
};

function makeGroup(input: {
  readonly key: string;
  readonly env: EnvironmentId;
  readonly id: string;
  readonly repositoryIdentity?: RepositoryIdentity | null;
  readonly isScratch?: boolean;
}): SpaceProjectGroupLike {
  const project: SpaceProjectLike = {
    environmentId: input.env,
    id: ProjectId.make(input.id),
    repositoryIdentity: input.repositoryIdentity ?? null,
    isScratch: input.isScratch ?? false,
  };
  return {
    key: input.key,
    pinned: false,
    archived: false,
    isScratch: input.isScratch ?? false,
    representative: project,
    memberProjectRefs: [{ environmentId: input.env, projectId: ProjectId.make(input.id) }],
    memberProjects: [project],
  };
}

describe("Spaces project identity and multi-membership", () => {
  it("matches the same Git repo across machines while keeping non-Git keys opaque and path-free", () => {
    const macApi = makeGroup({
      key: "github.com/acme/api",
      env: macEnv,
      id: "p-mac-1",
      repositoryIdentity: acmeApiRepo,
    });
    const winApi = makeGroup({
      key: "github.com/acme/api",
      env: winEnv,
      id: "p-win-9",
      repositoryIdentity: acmeApiWinRepo,
    });
    const localNotes = makeGroup({
      key: `${macEnv}:p-notes`,
      env: macEnv,
      id: "p-notes",
      repositoryIdentity: null,
    });

    let doc = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "work", name: "Work" }, 100);
    doc = setProjectGroupMembershipInSpace(doc, "work", macApi, true, 110);
    doc = setProjectGroupMembershipInSpace(doc, "work", localNotes, true, 120);

    const work = doc.spaces[0]!;
    expect(isProjectGroupInSpace(work, winApi)).toBe(true);
    expect(isProjectInSpace(work, winApi.representative!)).toBe(true);

    const localKey = canonicalSpaceProjectKeyForProject(localNotes.representative!);
    expect(localKey).toBe(`project:${macEnv}:p-notes`);
    expect(localKey).not.toContain("/");
    expect(localKey).not.toContain("\\");
    expect(isProjectGroupInSpace(work, localNotes)).toBe(true);
  });

  it("supports a project belonging to multiple Spaces independently", () => {
    const sharedProject = makeGroup({
      key: "github.com/acme/api",
      env: macEnv,
      id: "p-1",
      repositoryIdentity: acmeApiRepo,
    });

    let doc = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "work", name: "Work" }, 100);
    doc = createSpace(doc, { id: "personal", name: "Personal" }, 110);
    doc = setProjectGroupMembershipInSpace(doc, "work", sharedProject, true, 120);
    doc = setProjectGroupMembershipInSpace(doc, "personal", sharedProject, true, 130);

    expect(countSpaceProjects(doc.spaces[0]!, [sharedProject])).toBe(1);
    expect(countSpaceProjects(doc.spaces[1]!, [sharedProject])).toBe(1);

    doc = setProjectGroupMembershipInSpace(doc, "work", sharedProject, false, 140);
    const work = doc.spaces.find((space) => space.id === "work")!;
    const personal = doc.spaces.find((space) => space.id === "personal")!;
    expect(isProjectGroupInSpace(work, sharedProject)).toBe(false);
    expect(isProjectGroupInSpace(personal, sharedProject)).toBe(true);
  });

  it("returns an empty Set for an empty Space and respects includeNoProject for scratch projects", () => {
    const api = makeGroup({
      key: "github.com/acme/api",
      env: macEnv,
      id: "p-1",
      repositoryIdentity: acmeApiRepo,
    });
    const scratch = makeGroup({
      key: `${macEnv}:scratch`,
      env: macEnv,
      id: "scratch",
      isScratch: true,
    });

    const emptyDoc = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "empty", name: "Empty" }, 100);
    const emptyScope = resolveSpaceScope(emptyDoc.spaces[0]!, [api, scratch]);
    expect(emptyScope.scopedProjectKeys.size).toBe(0);
    expect(emptyScope.projectGroups).toEqual([]);

    const scratchDoc = createSpace(
      DEFAULT_SPACES_DOCUMENT,
      { id: "with-scratch", name: "Scratch", includeNoProject: true },
      100,
    );
    const scratchScope = resolveSpaceScope(scratchDoc.spaces[0]!, [api, scratch]);
    expect([...scratchScope.scopedProjectKeys]).toEqual([`${macEnv}:scratch`]);
    expect(countSpaceProjects(scratchDoc.spaces[0]!, [api, scratch])).toBe(0);
  });
});

describe("Spaces navigation, validation, ordering, and multi-environment sync", () => {
  it("cycles through All projects and Spaces, reorders, and validates duplicate names", () => {
    let doc = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "work", name: "Work" }, 100);
    doc = createSpace(doc, { id: "personal", name: "Personal" }, 110);

    expect(spaceNameError("work", doc.spaces)).not.toBeNull();
    expect(spaceNameError("Work", doc.spaces, "work")).toBeNull();

    expect(cycleSpaceId(doc.spaces, null, 1)).toBe("work");
    expect(cycleSpaceId(doc.spaces, "work", 1)).toBe("personal");
    expect(cycleSpaceId(doc.spaces, "personal", 1)).toBeNull();
    expect(cycleSpaceId(doc.spaces, null, -1)).toBe("personal");

    doc = reorderSpaces(doc, ["personal", "work"], 200);
    expect(doc.spaces.map((space) => space.id)).toEqual(["personal", "work"]);
  });

  it("reveals routes inside the active Space without switching, or switches to a unique Space / All", () => {
    const api = makeGroup({
      key: "github.com/acme/api",
      env: macEnv,
      id: "p-1",
      repositoryIdentity: acmeApiRepo,
    });
    const notes = makeGroup({ key: `${macEnv}:p-2`, env: macEnv, id: "p-2" });

    let doc = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "work", name: "Work" }, 100);
    doc = createSpace(doc, { id: "personal", name: "Personal" }, 110);
    doc = setProjectGroupMembershipInSpace(doc, "work", api, true, 120);
    doc = setProjectGroupMembershipInSpace(doc, "personal", notes, true, 130);

    expect(
      resolveRouteRevealSpace({
        spaces: doc.spaces,
        activeSpaceId: "work",
        targetProjectGroup: api,
      }),
    ).toEqual({ nextSpaceId: "work", changed: false });

    expect(
      resolveRouteRevealSpace({
        spaces: doc.spaces,
        activeSpaceId: "work",
        targetProjectGroup: notes,
      }),
    ).toEqual({ nextSpaceId: "personal", changed: true });

    doc = setProjectGroupMembershipInSpace(doc, "work", notes, true, 140);
    expect(
      resolveRouteRevealSpace({
        spaces: doc.spaces,
        activeSpaceId: "personal",
        targetProjectGroup: api,
      }),
    ).toEqual({ nextSpaceId: "work", changed: true });

    const unassigned = makeGroup({ key: `${macEnv}:p-3`, env: macEnv, id: "p-3" });
    expect(
      resolveRouteRevealSpace({
        spaces: doc.spaces,
        activeSpaceId: "work",
        targetProjectGroup: unassigned,
      }),
    ).toEqual({ nextSpaceId: null, changed: true });
  });

  it("never pushes to read-only or sync-excluded environments and propagates deletions", () => {
    const initial = createSpace(DEFAULT_SPACES_DOCUMENT, { id: "work", name: "Work" }, 100);
    const deleted = deleteSpace(initial, "work", 300);
    const privateShared: Space = {
      id: "shared-secret",
      name: "Shared Server Space",
      icon: null,
      color: null,
      theme: null,
      order: 0,
      orderUpdatedAt: 0,
      includeNoProject: false,
      memberships: [],
      createdAt: 200,
      updatedAt: 200,
    };

    const result = reconcileSpacesAcrossEnvironments({
      localDoc: deleted,
      environmentDocs: [
        { environmentId: macEnv, doc: initial, writable: true },
        { environmentId: winEnv, doc: initial, writable: false },
        {
          environmentId: sharedEnv,
          doc: { spaces: [privateShared], tombstones: [] },
          writable: true,
        },
      ],
      excludedEnvironmentIds: new Set([sharedEnv]),
      now: 400,
    });

    expect(result.mergedDoc.spaces).toEqual([]);
    expect(result.mergedDoc.tombstones).toEqual([{ id: "work", deletedAt: 300 }]);
    expect(result.environmentsToPush).toEqual([macEnv]);
  });
});
