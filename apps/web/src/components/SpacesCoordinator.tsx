import { useEffect, useRef } from "react";
import { mergeSpacesDocuments, type EnvironmentId } from "@t3tools/contracts";
import { findSpaceById } from "@t3tools/client-runtime/state/spaces";

import { pushSpacesDocumentToEnvironments, useSpacesSyncSnapshot } from "../hooks/useSpaces";
import { persistClientSettingsUpdate, useClientSettingsHydrated } from "../hooks/useSettings";
import { useUiStateStore } from "../uiStateStore";

/**
 * Reconciles Spaces definitions across connected writable environments and the local offline cache.
 * Runs silently on existing server config WebSocket updates (zero polling).
 */
export function SpacesCoordinator() {
  const hydrated = useClientSettingsHydrated();
  const { mergedDoc, shouldUpdateLocal, environmentsToPush } = useSpacesSyncSnapshot();
  const storedActiveSpaceId = useUiStateStore((store) => store.activeSpaceId);
  const setActiveSpaceId = useUiStateStore((store) => store.setActiveSpaceId);
  const lastPushedSignatureRef = useRef<Map<EnvironmentId, string>>(new Map());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists reconciled server Spaces into the client persistence layer
  useEffect(() => {
    if (!hydrated || !shouldUpdateLocal) return;
    // Merge rather than replace: a local edit may have landed since this render.
    void persistClientSettingsUpdate((current) => ({
      ...current,
      spacesCache: mergeSpacesDocuments(current.spacesCache, mergedDoc, Date.now()),
    }));
  }, [hydrated, shouldUpdateLocal, mergedDoc]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes reconciled Spaces over WebSocket RPC to connected writable environments that are behind
  useEffect(() => {
    if (!hydrated || environmentsToPush.length === 0) return;
    const signature = JSON.stringify(mergedDoc);
    const pendingTargets = environmentsToPush.filter(
      (environmentId) => lastPushedSignatureRef.current.get(environmentId) !== signature,
    );
    if (pendingTargets.length === 0) return;
    for (const environmentId of pendingTargets) {
      lastPushedSignatureRef.current.set(environmentId, signature);
    }
    void pushSpacesDocumentToEnvironments(mergedDoc, pendingTargets);
  }, [hydrated, mergedDoc, environmentsToPush]);

  // Fall back to All projects if the active Space was deleted (locally or synced via tombstone).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconciles device-local activeSpaceId when its Space is deleted remotely
  useEffect(() => {
    if (!hydrated || storedActiveSpaceId === null) return;
    const deleted = mergedDoc.tombstones.some((t) => t.id === storedActiveSpaceId);
    const exists = findSpaceById(mergedDoc, storedActiveSpaceId) !== null;
    if (deleted || (!exists && mergedDoc.spaces.length > 0)) {
      setActiveSpaceId(null);
    }
  }, [hydrated, mergedDoc, storedActiveSpaceId, setActiveSpaceId]);

  return null;
}
