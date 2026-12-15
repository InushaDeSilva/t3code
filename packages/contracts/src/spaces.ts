import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ForwardCompatibleArray, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ProjectIconColor, ProjectIconOverride } from "./project.ts";

export const SPACE_NAME_MAX_LENGTH = 80;
export const SPACE_MAX_COUNT = 64;
const SPACE_MAX_MEMBERSHIPS_PER_SPACE = 512;
const SPACE_MAX_TOMBSTONES = 256;
export const SPACE_TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export const SpaceProjectMembership = Schema.Struct({
  projectKey: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
  present: Schema.Boolean,
  updatedAt: Schema.Number,
});
export type SpaceProjectMembership = typeof SpaceProjectMembership.Type;

export const Space = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(SPACE_NAME_MAX_LENGTH)),
  icon: Schema.NullOr(ProjectIconOverride).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  color: Schema.NullOr(ProjectIconColor).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  theme: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(64))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null)),
  ),
  order: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  // Reordering has its own clock so it never overwrites a concurrent rename or theme change.
  orderUpdatedAt: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  includeNoProject: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  memberships: ForwardCompatibleArray(SpaceProjectMembership).pipe(
    Schema.withDecodingDefault(Effect.succeed([] as ReadonlyArray<SpaceProjectMembership>)),
  ),
  createdAt: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  updatedAt: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
});
export type Space = typeof Space.Type;

export const SpaceTombstone = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  deletedAt: Schema.Number,
});
export type SpaceTombstone = typeof SpaceTombstone.Type;

export const SpacesDocument = Schema.Struct({
  spaces: ForwardCompatibleArray(Space).pipe(
    Schema.withDecodingDefault(Effect.succeed([] as ReadonlyArray<Space>)),
  ),
  tombstones: ForwardCompatibleArray(SpaceTombstone).pipe(
    Schema.withDecodingDefault(Effect.succeed([] as ReadonlyArray<SpaceTombstone>)),
  ),
});
export type SpacesDocument = typeof SpacesDocument.Type;

export const DEFAULT_SPACES_DOCUMENT: SpacesDocument = {
  spaces: [],
  tombstones: [],
};

function stableMetadataTieBreakKey(space: Space): string {
  return JSON.stringify([space.name, space.icon, space.color, space.theme, space.includeNoProject]);
}

function mergeSpaceMemberships(
  left: ReadonlyArray<SpaceProjectMembership>,
  right: ReadonlyArray<SpaceProjectMembership>,
): ReadonlyArray<SpaceProjectMembership> {
  const byKey = new Map<string, SpaceProjectMembership>();
  const ingest = (entries: ReadonlyArray<SpaceProjectMembership>) => {
    for (const entry of entries) {
      const existing = byKey.get(entry.projectKey);
      if (
        existing === undefined ||
        entry.updatedAt > existing.updatedAt ||
        (entry.updatedAt === existing.updatedAt && entry.present && !existing.present)
      ) {
        byKey.set(entry.projectKey, entry);
      }
    }
  };
  ingest(left);
  ingest(right);
  const merged = [...byKey.values()].sort((a, b) => a.projectKey.localeCompare(b.projectKey));
  if (merged.length <= SPACE_MAX_MEMBERSHIPS_PER_SPACE) return merged;
  // Retain active memberships first, then newest removals.
  const active = merged.filter((m) => m.present);
  const removed = merged
    .filter((m) => !m.present)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, Math.max(0, SPACE_MAX_MEMBERSHIPS_PER_SPACE - active.length));
  return [...active.slice(0, SPACE_MAX_MEMBERSHIPS_PER_SPACE), ...removed].sort((a, b) =>
    a.projectKey.localeCompare(b.projectKey),
  );
}

function mergeTwoSpaces(left: Space, right: Space): Space {
  const pickRightMeta =
    right.updatedAt > left.updatedAt ||
    (right.updatedAt === left.updatedAt &&
      stableMetadataTieBreakKey(right) > stableMetadataTieBreakKey(left));
  const winner = pickRightMeta ? right : left;
  const pickRightOrder =
    right.orderUpdatedAt > left.orderUpdatedAt ||
    (right.orderUpdatedAt === left.orderUpdatedAt && right.order < left.order);
  const orderWinner = pickRightOrder ? right : left;
  return {
    id: left.id,
    name: winner.name,
    icon: winner.icon,
    color: winner.color,
    theme: winner.theme,
    order: orderWinner.order,
    orderUpdatedAt: orderWinner.orderUpdatedAt,
    includeNoProject: winner.includeNoProject,
    memberships: mergeSpaceMemberships(left.memberships, right.memberships),
    createdAt: Math.min(left.createdAt, right.createdAt),
    updatedAt: Math.max(left.updatedAt, right.updatedAt),
  };
}

function compareSpacesCanonical(left: Space, right: Space): number {
  if (left.order !== right.order) return left.order - right.order;
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
  return left.id.localeCompare(right.id);
}

/**
 * Commutative, associative, idempotent CRDT merge for Spaces documents.
 * Reconciles concurrent metadata edits, per-project memberships, and deletion tombstones.
 */
export function mergeSpacesDocuments(
  left: SpacesDocument,
  right: SpacesDocument,
  now?: number,
): SpacesDocument {
  const tombstonesById = new Map<string, number>();
  for (const tombstone of [...left.tombstones, ...right.tombstones]) {
    const existing = tombstonesById.get(tombstone.id);
    if (existing === undefined || tombstone.deletedAt > existing) {
      tombstonesById.set(tombstone.id, tombstone.deletedAt);
    }
  }

  const spacesById = new Map<string, Space>();
  for (const space of [...left.spaces, ...right.spaces]) {
    const existing = spacesById.get(space.id);
    spacesById.set(space.id, existing ? mergeTwoSpaces(existing, space) : space);
  }

  const survivingSpaces: Space[] = [];
  for (const space of spacesById.values()) {
    const deletedAt = tombstonesById.get(space.id);
    const maxMembershipUpdate = space.memberships.reduce(
      (max, entry) => Math.max(max, entry.updatedAt),
      space.updatedAt,
    );
    if (deletedAt !== undefined && deletedAt >= Math.max(space.updatedAt, maxMembershipUpdate)) {
      continue;
    }
    survivingSpaces.push(space);
  }
  // Never truncate here: a dropped Space has no tombstone and would be lost for good once the
  // merged document is written back. `SPACE_MAX_COUNT` is enforced when creating Spaces instead.
  survivingSpaces.sort(compareSpacesCanonical);
  const survivingIds = new Set(survivingSpaces.map((space) => space.id));

  const cutoff = now !== undefined ? now - SPACE_TOMBSTONE_TTL_MS : Number.NEGATIVE_INFINITY;
  const tombstones = [...tombstonesById.entries()]
    .filter(([id, deletedAt]) => deletedAt >= cutoff && !survivingIds.has(id))
    .map(([id, deletedAt]): SpaceTombstone => ({ id, deletedAt }))
    .sort((a, b) =>
      b.deletedAt !== a.deletedAt ? b.deletedAt - a.deletedAt : a.id.localeCompare(b.id),
    )
    .slice(0, SPACE_MAX_TOMBSTONES)
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    spaces: survivingSpaces,
    tombstones,
  };
}

export function spacesDocumentsEqual(left: SpacesDocument, right: SpacesDocument): boolean {
  if (
    left.spaces.length !== right.spaces.length ||
    left.tombstones.length !== right.tombstones.length
  ) {
    return false;
  }
  for (let i = 0; i < left.tombstones.length; i += 1) {
    const a = left.tombstones[i]!;
    const b = right.tombstones[i]!;
    if (a.id !== b.id || a.deletedAt !== b.deletedAt) return false;
  }
  for (let i = 0; i < left.spaces.length; i += 1) {
    const a = left.spaces[i]!;
    const b = right.spaces[i]!;
    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.color !== b.color ||
      a.theme !== b.theme ||
      a.order !== b.order ||
      a.orderUpdatedAt !== b.orderUpdatedAt ||
      a.includeNoProject !== b.includeNoProject ||
      a.createdAt !== b.createdAt ||
      a.updatedAt !== b.updatedAt ||
      JSON.stringify(a.icon) !== JSON.stringify(b.icon) ||
      a.memberships.length !== b.memberships.length
    ) {
      return false;
    }
    for (let j = 0; j < a.memberships.length; j += 1) {
      const ma = a.memberships[j]!;
      const mb = b.memberships[j]!;
      if (
        ma.projectKey !== mb.projectKey ||
        ma.present !== mb.present ||
        ma.updatedAt !== mb.updatedAt
      ) {
        return false;
      }
    }
  }
  return true;
}
