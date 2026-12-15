import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  ClientSettingsSchema,
  DEFAULT_SPACES_DOCUMENT,
  mergeSpacesDocuments,
  ServerSettings,
  SPACE_MAX_COUNT,
  SPACE_TOMBSTONE_TTL_MS,
  spacesDocumentsEqual,
  type Space,
  type SpacesDocument,
} from "./index.ts";

const decodeServerSettings = Schema.decodeSync(ServerSettings);
const decodeClientSettings = Schema.decodeSync(ClientSettingsSchema);

function makeSpace(
  overrides: Partial<Space> & { readonly id: string; readonly name: string },
): Space {
  return {
    icon: null,
    color: null,
    theme: null,
    order: 0,
    orderUpdatedAt: 0,
    includeNoProject: false,
    memberships: [],
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe("mergeSpacesDocuments CRDT invariants", () => {
  it("is commutative, associative, and idempotent across concurrent offline edits", () => {
    const docA: SpacesDocument = {
      spaces: [
        makeSpace({
          id: "work",
          name: "Work Renamed",
          color: "blue",
          order: 0,
          updatedAt: 200,
          memberships: [
            { projectKey: "repo:github.com/acme/api", present: true, updatedAt: 150 },
            { projectKey: "repo:github.com/acme/web", present: true, updatedAt: 180 },
          ],
        }),
      ],
      tombstones: [],
    };
    const docB: SpacesDocument = {
      spaces: [
        makeSpace({
          id: "work",
          name: "Work",
          color: "green",
          order: 0,
          updatedAt: 120,
          memberships: [
            { projectKey: "repo:github.com/acme/api", present: false, updatedAt: 210 },
            { projectKey: "repo:github.com/acme/billing", present: true, updatedAt: 190 },
          ],
        }),
        makeSpace({
          id: "personal",
          name: "Personal",
          order: 1,
          createdAt: 130,
          updatedAt: 130,
          memberships: [{ projectKey: "project:env-1:p-1", present: true, updatedAt: 130 }],
        }),
      ],
      tombstones: [],
    };
    const docC: SpacesDocument = {
      spaces: [
        makeSpace({
          id: "personal",
          name: "Personal",
          order: 1,
          createdAt: 130,
          updatedAt: 130,
        }),
      ],
      tombstones: [{ id: "archived", deletedAt: 250 }],
    };

    const ab = mergeSpacesDocuments(docA, docB);
    const ba = mergeSpacesDocuments(docB, docA);
    expect(spacesDocumentsEqual(ab, ba)).toBe(true);
    expect(spacesDocumentsEqual(mergeSpacesDocuments(ab, ab), ab)).toBe(true);

    const abThenC = mergeSpacesDocuments(ab, docC);
    const aThenBc = mergeSpacesDocuments(docA, mergeSpacesDocuments(docB, docC));
    expect(spacesDocumentsEqual(abThenC, aThenBc)).toBe(true);

    const mergedWork = ab.spaces.find((space) => space.id === "work");
    expect(mergedWork?.name).toBe("Work Renamed");
    expect(mergedWork?.color).toBe("blue");
    expect(mergedWork?.memberships).toEqual([
      { projectKey: "repo:github.com/acme/api", present: false, updatedAt: 210 },
      { projectKey: "repo:github.com/acme/billing", present: true, updatedAt: 190 },
      { projectKey: "repo:github.com/acme/web", present: true, updatedAt: 180 },
    ]);
  });

  it("prevents deleted spaces from resurrecting when an offline device reconnects", () => {
    const deletedDoc: SpacesDocument = {
      spaces: [],
      tombstones: [{ id: "work", deletedAt: 500 }],
    };
    const staleOfflineDoc: SpacesDocument = {
      spaces: [
        makeSpace({
          id: "work",
          name: "Work",
          updatedAt: 300,
          memberships: [{ projectKey: "repo:github.com/acme/api", present: true, updatedAt: 400 }],
        }),
      ],
      tombstones: [],
    };

    const merged = mergeSpacesDocuments(deletedDoc, staleOfflineDoc);
    expect(merged.spaces).toEqual([]);
    expect(merged.tombstones).toEqual([{ id: "work", deletedAt: 500 }]);
  });

  it("keeps a concurrent rename when another device reorders the same space", () => {
    const renamed: SpacesDocument = {
      spaces: [makeSpace({ id: "work", name: "Client work", order: 0, updatedAt: 300 })],
      tombstones: [],
    };
    const reordered: SpacesDocument = {
      spaces: [
        makeSpace({ id: "work", name: "Work", order: 3, orderUpdatedAt: 400, updatedAt: 100 }),
      ],
      tombstones: [],
    };
    for (const merged of [
      mergeSpacesDocuments(renamed, reordered),
      mergeSpacesDocuments(reordered, renamed),
    ]) {
      expect(merged.spaces[0]?.name).toBe("Client work");
      expect(merged.spaces[0]?.order).toBe(3);
    }
  });

  it("prunes expired tombstones and never silently drops spaces past the creation cap", () => {
    const now = SPACE_TOMBSTONE_TTL_MS + 10_000;
    const doc: SpacesDocument = {
      spaces: Array.from({ length: SPACE_MAX_COUNT + 5 }, (_, index) =>
        makeSpace({
          id: `space-${String(index).padStart(3, "0")}`,
          name: `Space ${index}`,
          order: index,
          createdAt: index,
          updatedAt: index,
        }),
      ),
      tombstones: [
        { id: "old", deletedAt: 1_000 },
        { id: "fresh", deletedAt: now - 1_000 },
      ],
    };

    const merged = mergeSpacesDocuments(DEFAULT_SPACES_DOCUMENT, doc, now);
    expect(merged.spaces).toHaveLength(SPACE_MAX_COUNT + 5);
    expect(merged.tombstones).toEqual([{ id: "fresh", deletedAt: now - 1_000 }]);
  });
});

describe("Spaces schema backward compatibility", () => {
  it("defaults spaces on ServerSettings and ClientSettings when absent in older payloads", () => {
    const serverDecoded = decodeServerSettings({});
    expect(serverDecoded.spaces).toEqual(DEFAULT_SPACES_DOCUMENT);

    const clientDecoded = decodeClientSettings({});
    expect(clientDecoded.spacesCache).toEqual(DEFAULT_SPACES_DOCUMENT);
    expect(clientDecoded.spacesSyncEnvironmentIds).toEqual([]);
  });
});
