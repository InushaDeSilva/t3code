import { useAtomValue } from "@effect/atom-react";
import {
  AuthSettingsWriteScope,
  DEFAULT_SPACES_DOCUMENT,
  mergeSpacesDocuments,
  sessionGrantsScope,
  type EnvironmentId,
  type ProjectIconColor,
  type ProjectIconOverride,
  type Space,
  type SpacesDocument,
} from "@t3tools/contracts";
import {
  createSpace as createSpaceInDocument,
  cycleSpaceId,
  deleteSpace as deleteSpaceInDocument,
  findSpaceById,
  listOrderedSpaces,
  reconcileSpacesAcrossEnvironments,
  reorderSpaces as reorderSpacesInDocument,
  setProjectGroupMembershipInSpace,
  setSpaceProjectGroups,
  updateSpace as updateSpaceInDocument,
  type SpaceProjectGroupLike,
} from "@t3tools/client-runtime/state/spaces";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { supportsSharedSettingsSync } from "@t3tools/client-runtime/state/shared-settings";
import { AsyncResult } from "effect/reactivity";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentIdsKey } from "../state/environmentAtomList";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import { serverEnvironment } from "../state/server";
import { environmentSessionStatesAtom, readEnvironmentScope } from "../state/session";
import { useUiStateStore } from "../uiStateStore";
import { persistClientSettingsUpdate, useClientSettings } from "./useSettings";
import { randomUUID } from "../lib/utils";

export interface SpaceEnvironmentSyncStatus {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connected: boolean;
  readonly writable: boolean;
  readonly primary: boolean;
  readonly excluded: boolean;
  readonly doc: SpacesDocument;
}

export function useSpacesSyncSnapshot(): {
  readonly localDoc: SpacesDocument;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly environmentStatuses: ReadonlyArray<SpaceEnvironmentSyncStatus>;
  readonly mergedDoc: SpacesDocument;
  readonly shouldUpdateLocal: boolean;
  readonly environmentsToPush: ReadonlyArray<EnvironmentId>;
  readonly spaces: ReadonlyArray<Space>;
} {
  const rawLocalDoc = useClientSettings((settings) => settings?.spacesCache);
  const localDoc =
    rawLocalDoc && Array.isArray(rawLocalDoc.spaces) && Array.isArray(rawLocalDoc.tombstones)
      ? rawLocalDoc
      : DEFAULT_SPACES_DOCUMENT;
  const optedInList = useClientSettings((settings) => settings?.spacesSyncEnvironmentIds);
  const optedInEnvironmentIds = new Set<EnvironmentId>(
    Array.isArray(optedInList) ? optedInList : [],
  );
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const excludedEnvironmentIds = new Set<EnvironmentId>(
    environments
      .map((env) => env.environmentId)
      .filter(
        (environmentId) =>
          environmentId !== primaryEnvironmentId && !optedInEnvironmentIds.has(environmentId),
      ),
  );
  const connectedEnvs = environments.filter(supportsSharedSettingsSync);
  const connectedIds = connectedEnvs.map((env) => env.environmentId);
  const sessionResults = useAtomValue(
    environmentSessionStatesAtom(environmentIdsKey(connectedIds)),
  );

  const writableByEnvId = new Map<EnvironmentId, boolean>();
  connectedIds.forEach((environmentId, index) => {
    const result = sessionResults[index];
    const session =
      result && result._tag !== "Failure" ? AsyncResult.getOrElse(result, () => null) : null;
    writableByEnvId.set(
      environmentId,
      session !== null && sessionGrantsScope(session, AuthSettingsWriteScope),
    );
  });

  const environmentStatuses: SpaceEnvironmentSyncStatus[] = environments.map((env) => {
    const connected = supportsSharedSettingsSync(env);
    return {
      environmentId: env.environmentId,
      label: env.label,
      connected,
      writable: connected && (writableByEnvId.get(env.environmentId) ?? false),
      primary: env.environmentId === primaryEnvironmentId,
      excluded: excludedEnvironmentIds.has(env.environmentId),
      doc: env.serverConfig?.settings.spaces ?? DEFAULT_SPACES_DOCUMENT,
    };
  });

  const reconciliation = reconcileSpacesAcrossEnvironments({
    localDoc,
    environmentDocs: environmentStatuses
      .filter((status) => status.connected)
      .map((status) => ({
        environmentId: status.environmentId,
        doc: status.doc,
        writable: status.writable,
      })),
    excludedEnvironmentIds,
  });

  return {
    localDoc,
    excludedEnvironmentIds,
    environmentStatuses,
    mergedDoc: reconciliation.mergedDoc,
    shouldUpdateLocal: reconciliation.shouldUpdateLocal,
    environmentsToPush: reconciliation.environmentsToPush,
    spaces: listOrderedSpaces(reconciliation.mergedDoc),
  };
}

export function useSpaces(): ReadonlyArray<Space> {
  return useSpacesSyncSnapshot().spaces;
}

export function useActiveSpace(): {
  readonly spaces: ReadonlyArray<Space>;
  readonly activeSpaceId: string | null;
  readonly activeSpace: Space | null;
} {
  const { spaces, mergedDoc } = useSpacesSyncSnapshot();
  const storedActiveSpaceId = useUiStateStore((store) => store.activeSpaceId);
  const activeSpace = findSpaceById(mergedDoc, storedActiveSpaceId);
  return {
    spaces,
    activeSpaceId: activeSpace?.id ?? null,
    activeSpace,
  };
}

export async function pushSpacesDocumentToEnvironments(
  doc: SpacesDocument,
  targetEnvironmentIds: ReadonlyArray<EnvironmentId>,
): Promise<void> {
  if (targetEnvironmentIds.length === 0) return;
  await Promise.all(
    targetEnvironmentIds.map((environmentId) =>
      runAtomCommand(
        appAtomRegistry,
        serverEnvironment.updateSettings,
        { environmentId, input: { patch: { spaces: doc } } },
        { reportFailure: false },
      ),
    ),
  );
}

export function useSpacesActions() {
  const { mergedDoc, environmentStatuses } = useSpacesSyncSnapshot();
  const setActiveSpaceIdStore = useUiStateStore((store) => store.setActiveSpaceId);

  const commitSpacesMutation = async (
    updater: (doc: SpacesDocument, now: number) => SpacesDocument,
  ): Promise<SpacesDocument> => {
    const now = Date.now();
    // Rebase on the latest persisted cache: `mergedDoc` is from the last render and misses
    // edits committed since, such as a second toggle before re-render.
    let nextDoc = mergedDoc;
    await persistClientSettingsUpdate((current) => {
      nextDoc = updater(mergeSpacesDocuments(current.spacesCache, mergedDoc, now), now);
      return { ...current, spacesCache: nextDoc };
    });
    const writableTargets = environmentStatuses
      .filter(
        (status) =>
          status.connected &&
          !status.excluded &&
          status.writable &&
          readEnvironmentScope(status.environmentId, AuthSettingsWriteScope),
      )
      .map((status) => status.environmentId);
    void pushSpacesDocumentToEnvironments(nextDoc, writableTargets);
    return nextDoc;
  };

  const createSpace = async (input: {
    readonly name: string;
    readonly icon?: ProjectIconOverride | null;
    readonly color?: ProjectIconColor | null;
    readonly theme?: string | null;
    readonly includeNoProject?: boolean;
    readonly projectKeys?: ReadonlyArray<string>;
    readonly activate?: boolean;
  }): Promise<string> => {
    const id = randomUUID();
    await commitSpacesMutation((doc, now) =>
      createSpaceInDocument(
        doc,
        {
          id,
          name: input.name,
          icon: input.icon ?? null,
          color: input.color ?? null,
          theme: input.theme ?? null,
          includeNoProject: input.includeNoProject ?? false,
          projectKeys: input.projectKeys ?? [],
        },
        now,
      ),
    );
    if (input.activate) {
      setActiveSpaceIdStore(id);
    }
    return id;
  };

  const updateSpace = async (
    spaceId: string,
    patch: {
      readonly name?: string;
      readonly icon?: ProjectIconOverride | null;
      readonly color?: ProjectIconColor | null;
      readonly theme?: string | null;
      readonly includeNoProject?: boolean;
    },
  ): Promise<void> => {
    await commitSpacesMutation((doc, now) => updateSpaceInDocument(doc, spaceId, patch, now));
  };

  const saveSpaceWithProjects = async (input: {
    readonly spaceId: string;
    readonly name: string;
    readonly icon: ProjectIconOverride | null;
    readonly color: ProjectIconColor | null;
    readonly theme: string | null;
    readonly includeNoProject: boolean;
    readonly allGroups: ReadonlyArray<SpaceProjectGroupLike>;
    readonly selectedGroupKeys: ReadonlySet<string>;
  }): Promise<void> => {
    await commitSpacesMutation((doc, now) => {
      const withMeta = updateSpaceInDocument(
        doc,
        input.spaceId,
        {
          name: input.name,
          icon: input.icon,
          color: input.color,
          theme: input.theme,
          includeNoProject: input.includeNoProject,
        },
        now,
      );
      return setSpaceProjectGroups(
        withMeta,
        input.spaceId,
        input.allGroups,
        input.selectedGroupKeys,
        input.includeNoProject,
        now + 1,
      );
    });
  };

  const deleteSpace = async (spaceId: string): Promise<void> => {
    if (useUiStateStore.getState().activeSpaceId === spaceId) {
      setActiveSpaceIdStore(null);
    }
    await commitSpacesMutation((doc, now) => deleteSpaceInDocument(doc, spaceId, now));
  };

  const reorderSpaces = async (orderedIds: ReadonlyArray<string>): Promise<void> => {
    await commitSpacesMutation((doc, now) => reorderSpacesInDocument(doc, orderedIds, now));
  };

  const setProjectInSpace = async (
    spaceId: string,
    group: SpaceProjectGroupLike,
    present: boolean,
  ): Promise<void> => {
    await commitSpacesMutation((doc, now) =>
      setProjectGroupMembershipInSpace(doc, spaceId, group, present, now),
    );
  };

  const setActiveSpaceId = (spaceId: string | null) => {
    setActiveSpaceIdStore(spaceId);
  };

  const cycleSpace = (direction: 1 | -1) => {
    const ordered = listOrderedSpaces(mergedDoc);
    const current = useUiStateStore.getState().activeSpaceId;
    const next = cycleSpaceId(ordered, current, direction);
    setActiveSpaceIdStore(next);
  };

  const setEnvironmentSyncEnabled = async (
    environmentId: EnvironmentId,
    enabled: boolean,
  ): Promise<void> => {
    await persistClientSettingsUpdate((current) => {
      const next = enabled
        ? current.spacesSyncEnvironmentIds.includes(environmentId)
          ? current.spacesSyncEnvironmentIds
          : [...current.spacesSyncEnvironmentIds, environmentId]
        : current.spacesSyncEnvironmentIds.filter((id) => id !== environmentId);
      return {
        ...current,
        spacesSyncEnvironmentIds: next,
      };
    });
  };

  return {
    createSpace,
    updateSpace,
    saveSpaceWithProjects,
    deleteSpace,
    reorderSpaces,
    setProjectInSpace,
    setActiveSpaceId,
    cycleSpace,
    setEnvironmentSyncEnabled,
  };
}
