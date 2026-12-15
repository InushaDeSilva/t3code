import {
  DEFAULT_SPACES_DOCUMENT,
  mergeSpacesDocuments,
  repositoryGroupingKeyOf,
  SPACE_MAX_COUNT,
  SPACE_NAME_MAX_LENGTH,
  spacesDocumentsEqual,
  type EnvironmentId,
  type ProjectIconColor,
  type ProjectIconOverride,
  type ProjectId,
  type RepositoryIdentity,
  type ScopedProjectRef,
  type Space,
  type SpaceProjectMembership,
  type SpacesDocument,
} from "@t3tools/contracts";
import { mFallback, msg, type M } from "gt-i18n";
import { pickableProjectGroups } from "./projectGrouping.ts";

const SPACE_PROJECT_PREFIX_REPO = "repo:";
const SPACE_PROJECT_PREFIX_LOCAL = "project:";

export interface SpaceProjectLike {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  readonly isScratch?: boolean | undefined;
}

export interface SpaceProjectGroupLike {
  readonly key?: string | undefined;
  readonly projectKey?: string | undefined;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly isScratch?: boolean | undefined;
  readonly representative?: SpaceProjectLike | undefined;
  readonly environmentId?: EnvironmentId | undefined;
  readonly id?: ProjectId | undefined;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  readonly memberProjectRefs?: ReadonlyArray<ScopedProjectRef> | undefined;
  readonly projectRefs?: ReadonlyArray<ScopedProjectRef> | undefined;
  readonly memberProjects?: ReadonlyArray<SpaceProjectLike> | undefined;
  readonly projects?: ReadonlyArray<SpaceProjectLike> | undefined;
}

function groupProjectRefsOf(group: SpaceProjectGroupLike): ReadonlyArray<ScopedProjectRef> {
  return group.memberProjectRefs ?? group.projectRefs ?? [];
}

function groupKeyOf(group: SpaceProjectGroupLike): string {
  return group.projectKey ?? group.key ?? "";
}

function groupRepresentativeOf(group: SpaceProjectGroupLike): SpaceProjectLike | null {
  if (group.representative) return group.representative;
  if (group.environmentId !== undefined && group.id !== undefined) {
    return {
      environmentId: group.environmentId,
      id: group.id,
      repositoryIdentity: group.repositoryIdentity ?? null,
      isScratch: group.isScratch,
    };
  }
  return group.memberProjects?.[0] ?? group.projects?.[0] ?? null;
}

function groupMembers(group: SpaceProjectGroupLike): ReadonlyArray<SpaceProjectLike> {
  if (group.memberProjects) return group.memberProjects;
  if (group.projects) return group.projects;
  const rep = groupRepresentativeOf(group);
  return rep ? [rep] : [];
}

function isGroupScratch(group: SpaceProjectGroupLike): boolean {
  return group.isScratch === true || groupRepresentativeOf(group)?.isScratch === true;
}

export function canonicalSpaceProjectKeyForProject(project: SpaceProjectLike): string | null {
  if (project.isScratch) return null;
  const repoKey = project.repositoryIdentity
    ? repositoryGroupingKeyOf(project.repositoryIdentity)
    : null;
  if (repoKey && !repoKey.includes("\0")) {
    return `${SPACE_PROJECT_PREFIX_REPO}${repoKey}`;
  }
  return `${SPACE_PROJECT_PREFIX_LOCAL}${project.environmentId}:${project.id}`;
}

export function canonicalSpaceProjectKeyForGroup(group: SpaceProjectGroupLike): string | null {
  if (isGroupScratch(group)) return null;
  const groupKey = groupKeyOf(group);
  const members = groupMembers(group);
  const repoMember = members.find((member) => member.repositoryIdentity != null);
  if (repoMember?.repositoryIdentity) {
    const repoKey = repositoryGroupingKeyOf(repoMember.repositoryIdentity);
    if (repoKey && !repoKey.includes("\0")) {
      if (groupKey === repoKey || groupKey.startsWith(`${repoKey}::`)) {
        return `${SPACE_PROJECT_PREFIX_REPO}${groupKey}`;
      }
      return `${SPACE_PROJECT_PREFIX_REPO}${repoKey}`;
    }
  }
  const rep = groupRepresentativeOf(group);
  if (!rep) return null;
  return `${SPACE_PROJECT_PREFIX_LOCAL}${rep.environmentId}:${rep.id}`;
}

function candidateSpaceProjectKeysForProject(project: SpaceProjectLike): ReadonlyArray<string> {
  if (project.isScratch) return [];
  const keys = new Set<string>();
  keys.add(`${SPACE_PROJECT_PREFIX_LOCAL}${project.environmentId}:${project.id}`);
  const repoKey = project.repositoryIdentity
    ? repositoryGroupingKeyOf(project.repositoryIdentity)
    : null;
  if (repoKey && !repoKey.includes("\0")) {
    keys.add(`${SPACE_PROJECT_PREFIX_REPO}${repoKey}`);
  }
  return [...keys];
}

function candidateSpaceProjectKeysForGroup(group: SpaceProjectGroupLike): ReadonlyArray<string> {
  if (isGroupScratch(group)) return [];
  const keys = new Set<string>();
  const canonical = canonicalSpaceProjectKeyForGroup(group);
  if (canonical) keys.add(canonical);
  for (const member of groupMembers(group)) {
    for (const candidate of candidateSpaceProjectKeysForProject(member)) {
      keys.add(candidate);
    }
  }
  for (const ref of groupProjectRefsOf(group)) {
    keys.add(`${SPACE_PROJECT_PREFIX_LOCAL}${ref.environmentId}:${ref.projectId}`);
  }
  return [...keys];
}

function activeSpaceMembershipKeySet(space: Space): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const membership of space.memberships) {
    if (membership.present) {
      keys.add(membership.projectKey);
    }
  }
  return keys;
}

export function isProjectInSpace(space: Space, project: SpaceProjectLike): boolean {
  if (project.isScratch) return space.includeNoProject;
  const active = activeSpaceMembershipKeySet(space);
  for (const key of candidateSpaceProjectKeysForProject(project)) {
    if (active.has(key)) return true;
  }
  return false;
}

export function isProjectGroupInSpace(
  space: Space,
  group: SpaceProjectGroupLike,
  activeKeys: ReadonlySet<string> = activeSpaceMembershipKeySet(space),
): boolean {
  if (isGroupScratch(group)) return space.includeNoProject;
  for (const key of candidateSpaceProjectKeysForGroup(group)) {
    if (activeKeys.has(key)) return true;
  }
  return false;
}

export function listOrderedSpaces(doc: SpacesDocument): ReadonlyArray<Space> {
  return [...doc.spaces].sort((left, right) => {
    if (left.order !== right.order) return left.order - right.order;
    if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
    return left.id.localeCompare(right.id);
  });
}

export function findSpaceById(doc: SpacesDocument, spaceId: string | null): Space | null {
  if (spaceId === null) return null;
  return doc.spaces.find((space) => space.id === spaceId) ?? null;
}

export function spaceNameError(
  name: string,
  spaces: ReadonlyArray<Pick<Space, "id" | "name">>,
  editingId?: string,
  resolve: M = mFallback,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return resolve(msg("Enter a name for this space."));
  if (trimmed.length > SPACE_NAME_MAX_LENGTH) {
    return resolve(msg`Use ${{ max: SPACE_NAME_MAX_LENGTH }} characters or fewer.`);
  }
  return spaces.some(
    (space) => space.id !== editingId && space.name.toLowerCase() === trimmed.toLowerCase(),
  )
    ? resolve(msg("A space with this name already exists."))
    : null;
}

export function createSpace(
  doc: SpacesDocument,
  input: {
    readonly id: string;
    readonly name: string;
    readonly icon?: ProjectIconOverride | null;
    readonly color?: ProjectIconColor | null;
    readonly theme?: string | null;
    readonly includeNoProject?: boolean;
    readonly projectKeys?: ReadonlyArray<string>;
  },
  now: number,
): SpacesDocument {
  const name = input.name.trim();
  if (!name || doc.spaces.length >= SPACE_MAX_COUNT) return doc;
  if (doc.spaces.some((existing) => existing.id === input.id)) return doc;
  const maxOrder = doc.spaces.reduce((max, space) => Math.max(max, space.order), -1);
  const memberships: SpaceProjectMembership[] = [...new Set(input.projectKeys ?? [])]
    .filter((key) => key.trim().length > 0)
    .sort((a, b) => a.localeCompare(b))
    .map((projectKey) => ({ projectKey, present: true, updatedAt: now }));
  const nextSpace: Space = {
    id: input.id,
    name,
    icon: input.icon ?? null,
    color: input.color ?? null,
    theme: input.theme ?? null,
    order: maxOrder + 1,
    orderUpdatedAt: now,
    includeNoProject: input.includeNoProject ?? false,
    memberships,
    createdAt: now,
    updatedAt: now,
  };
  return mergeSpacesDocuments(doc, { spaces: [nextSpace], tombstones: [] }, now);
}

export function updateSpace(
  doc: SpacesDocument,
  spaceId: string,
  patch: {
    readonly name?: string;
    readonly icon?: ProjectIconOverride | null;
    readonly color?: ProjectIconColor | null;
    readonly theme?: string | null;
    readonly includeNoProject?: boolean;
  },
  now: number,
): SpacesDocument {
  const existing = doc.spaces.find((space) => space.id === spaceId);
  if (!existing) return doc;
  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) return doc;
  const timestamp = Math.max(now, existing.updatedAt + 1);
  const updated: Space = {
    ...existing,
    name: nextName,
    icon: patch.icon !== undefined ? patch.icon : existing.icon,
    color: patch.color !== undefined ? patch.color : existing.color,
    theme: patch.theme !== undefined ? patch.theme : existing.theme,
    includeNoProject:
      patch.includeNoProject !== undefined ? patch.includeNoProject : existing.includeNoProject,
    updatedAt: timestamp,
  };
  return {
    ...doc,
    spaces: doc.spaces.map((space) => (space.id === spaceId ? updated : space)),
  };
}

export function deleteSpace(doc: SpacesDocument, spaceId: string, now: number): SpacesDocument {
  const existing = doc.spaces.find((space) => space.id === spaceId);
  const maxExistingTimestamp = existing
    ? existing.memberships.reduce(
        (max, entry) => Math.max(max, entry.updatedAt),
        existing.updatedAt,
      )
    : 0;
  const deletedAt = Math.max(now, maxExistingTimestamp + 1);
  return mergeSpacesDocuments(doc, { spaces: [], tombstones: [{ id: spaceId, deletedAt }] }, now);
}

export function reorderSpaces(
  doc: SpacesDocument,
  orderedIds: ReadonlyArray<string>,
  now: number,
): SpacesDocument {
  const rankById = new Map(orderedIds.map((id, index) => [id, index] as const));
  let changed = false;
  const spaces = listOrderedSpaces(doc).map((space, fallbackIndex) => {
    const nextOrder = rankById.get(space.id) ?? orderedIds.length + fallbackIndex;
    if (space.order === nextOrder) return space;
    changed = true;
    return {
      ...space,
      order: nextOrder,
      orderUpdatedAt: Math.max(now, space.orderUpdatedAt + 1),
    };
  });
  if (!changed) return doc;
  return {
    ...doc,
    spaces: spaces.sort((a, b) => a.order - b.order),
  };
}

function upsertSpaceMembershipEntries(
  memberships: ReadonlyArray<SpaceProjectMembership>,
  updates: ReadonlyArray<{ readonly projectKey: string; readonly present: boolean }>,
  now: number,
): ReadonlyArray<SpaceProjectMembership> {
  const byKey = new Map(memberships.map((entry) => [entry.projectKey, entry] as const));
  let changed = false;
  for (const update of updates) {
    const existing = byKey.get(update.projectKey);
    if (existing?.present === update.present) continue;
    changed = true;
    const updatedAt = Math.max(now, (existing?.updatedAt ?? 0) + 1);
    byKey.set(update.projectKey, {
      projectKey: update.projectKey,
      present: update.present,
      updatedAt,
    });
  }
  if (!changed) return memberships;
  return [...byKey.values()].sort((a, b) => a.projectKey.localeCompare(b.projectKey));
}

export function setProjectGroupMembershipInSpace(
  doc: SpacesDocument,
  spaceId: string,
  group: SpaceProjectGroupLike,
  present: boolean,
  now: number,
): SpacesDocument {
  const existing = doc.spaces.find((space) => space.id === spaceId);
  if (!existing) return doc;
  if (isGroupScratch(group)) {
    return updateSpace(doc, spaceId, { includeNoProject: present }, now);
  }
  const updates: Array<{ readonly projectKey: string; readonly present: boolean }> = [];
  if (present) {
    const canonical = canonicalSpaceProjectKeyForGroup(group);
    if (!canonical) return doc;
    updates.push({ projectKey: canonical, present: true });
  } else {
    const active = activeSpaceMembershipKeySet(existing);
    for (const key of candidateSpaceProjectKeysForGroup(group)) {
      if (active.has(key)) {
        updates.push({ projectKey: key, present: false });
      }
    }
  }
  if (updates.length === 0) return doc;
  const nextMemberships = upsertSpaceMembershipEntries(existing.memberships, updates, now);
  if (nextMemberships === existing.memberships) return doc;
  return {
    ...doc,
    spaces: doc.spaces.map((space) =>
      space.id === spaceId ? { ...space, memberships: nextMemberships } : space,
    ),
  };
}

export function setSpaceProjectGroups(
  doc: SpacesDocument,
  spaceId: string,
  allGroups: ReadonlyArray<SpaceProjectGroupLike>,
  selectedGroupKeys: ReadonlySet<string>,
  includeNoProject: boolean,
  now: number,
): SpacesDocument {
  let nextDoc = updateSpace(doc, spaceId, { includeNoProject }, now);
  const target = nextDoc.spaces.find((space) => space.id === spaceId);
  if (!target) return nextDoc;
  const active = activeSpaceMembershipKeySet(target);
  const updates: Array<{ readonly projectKey: string; readonly present: boolean }> = [];
  for (const group of allGroups) {
    if (isGroupScratch(group)) continue;
    const shouldInclude = selectedGroupKeys.has(groupKeyOf(group));
    const currentlyIncluded = isProjectGroupInSpace(target, group, active);
    if (shouldInclude && !currentlyIncluded) {
      const canonical = canonicalSpaceProjectKeyForGroup(group);
      if (canonical) updates.push({ projectKey: canonical, present: true });
    } else if (!shouldInclude && currentlyIncluded) {
      for (const key of candidateSpaceProjectKeysForGroup(group)) {
        if (active.has(key)) {
          updates.push({ projectKey: key, present: false });
        }
      }
    }
  }
  if (updates.length === 0) return nextDoc;
  const nextMemberships = upsertSpaceMembershipEntries(target.memberships, updates, now);
  if (nextMemberships === target.memberships) return nextDoc;
  nextDoc = {
    ...nextDoc,
    spaces: nextDoc.spaces.map((space) =>
      space.id === spaceId ? { ...space, memberships: nextMemberships } : space,
    ),
  };
  return nextDoc;
}

export function resolveSpaceScope<TGroup extends SpaceProjectGroupLike>(
  space: Space,
  groups: ReadonlyArray<TGroup>,
): {
  readonly projectGroups: TGroup[];
  readonly projectScopeKeys: string[];
  readonly scopedProjectKeys: Set<string>;
} {
  const activeKeys = activeSpaceMembershipKeySet(space);
  const projectGroups = pickableProjectGroups(groups).filter((group) =>
    isProjectGroupInSpace(space, group, activeKeys),
  );
  const projectScopeKeys = projectGroups.map((group) => groupKeyOf(group));
  const scopedProjectKeys = new Set(
    projectGroups.flatMap((group) =>
      groupProjectRefsOf(group).map((ref) => `${ref.environmentId}:${ref.projectId}`),
    ),
  );
  return { projectGroups, projectScopeKeys, scopedProjectKeys };
}

export function countSpaceProjects(
  space: Space,
  groups: ReadonlyArray<SpaceProjectGroupLike>,
): number {
  const activeKeys = activeSpaceMembershipKeySet(space);
  return pickableProjectGroups(groups).filter(
    (group) => !isGroupScratch(group) && isProjectGroupInSpace(space, group, activeKeys),
  ).length;
}

export function cycleSpaceId(
  spaces: ReadonlyArray<Pick<Space, "id">>,
  activeSpaceId: string | null,
  direction: 1 | -1,
): string | null {
  if (spaces.length === 0) return null;
  const cycle: ReadonlyArray<string | null> = [null, ...spaces.map((space) => space.id)];
  const currentIndex = cycle.indexOf(activeSpaceId);
  const baseIndex = currentIndex === -1 ? 0 : currentIndex;
  const nextIndex = (baseIndex + direction + cycle.length) % cycle.length;
  return cycle[nextIndex] ?? null;
}

export function resolveRouteRevealSpace(input: {
  readonly spaces: ReadonlyArray<Space>;
  readonly activeSpaceId: string | null;
  readonly targetProjectGroup: SpaceProjectGroupLike | null;
}): { readonly nextSpaceId: string | null; readonly changed: boolean } {
  if (input.activeSpaceId === null || input.targetProjectGroup === null) {
    return { nextSpaceId: input.activeSpaceId, changed: false };
  }
  const activeSpace = input.spaces.find((space) => space.id === input.activeSpaceId) ?? null;
  if (!activeSpace) {
    return { nextSpaceId: null, changed: true };
  }
  if (isProjectGroupInSpace(activeSpace, input.targetProjectGroup)) {
    return { nextSpaceId: input.activeSpaceId, changed: false };
  }
  const matchingSpaces = input.spaces.filter((space) =>
    isProjectGroupInSpace(space, input.targetProjectGroup!),
  );
  if (matchingSpaces.length === 1) {
    return { nextSpaceId: matchingSpaces[0]!.id, changed: true };
  }
  return { nextSpaceId: null, changed: true };
}

export function reconcileSpacesAcrossEnvironments(input: {
  readonly localDoc: SpacesDocument;
  readonly environmentDocs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly doc: SpacesDocument;
    readonly writable: boolean;
  }>;
  readonly excludedEnvironmentIds?: ReadonlySet<EnvironmentId>;
  readonly now?: number;
}): {
  readonly mergedDoc: SpacesDocument;
  readonly shouldUpdateLocal: boolean;
  readonly environmentsToPush: ReadonlyArray<EnvironmentId>;
} {
  const excluded = input.excludedEnvironmentIds ?? new Set<EnvironmentId>();
  let mergedDoc = mergeSpacesDocuments(DEFAULT_SPACES_DOCUMENT, input.localDoc, input.now);
  for (const env of input.environmentDocs) {
    if (excluded.has(env.environmentId)) continue;
    mergedDoc = mergeSpacesDocuments(mergedDoc, env.doc, input.now);
  }
  const shouldUpdateLocal = !spacesDocumentsEqual(mergedDoc, input.localDoc);
  const environmentsToPush: EnvironmentId[] = [];
  for (const env of input.environmentDocs) {
    if (!env.writable || excluded.has(env.environmentId)) continue;
    if (!spacesDocumentsEqual(mergedDoc, env.doc)) {
      environmentsToPush.push(env.environmentId);
    }
  }
  return { mergedDoc, shouldUpdateLocal, environmentsToPush };
}
