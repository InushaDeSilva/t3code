import type { Space } from "@t3tools/contracts";
import { countSpaceProjects } from "@t3tools/client-runtime/state/spaces";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { useCustomThemes } from "~/hooks/useCustomThemes";
import { useEnvironmentThemeDefinitions } from "~/hooks/useEnvironmentTheme";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useSpacesActions, useSpacesSyncSnapshot } from "~/hooks/useSpaces";
import { EMBER_THEME, GROVE_THEME, IRIS_THEME, OCEAN_THEME, T3_CHAT_THEME } from "~/themePalette";
import { useSpacesDialogStore } from "~/spacesDialogStore";
import { textDirection } from "~/textDirection";
import { SpaceIcon } from "../sidebar/SpaceIcon";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Switch } from "../ui/switch";

const BUILT_IN_THEME_LABELS: Readonly<Record<string, string>> = {
  light: msg("T3 Code Light"),
  dark: msg("T3 Code Dark"),
  [T3_CHAT_THEME.id]: T3_CHAT_THEME.label,
  [GROVE_THEME.id]: GROVE_THEME.label,
  [OCEAN_THEME.id]: OCEAN_THEME.label,
  [EMBER_THEME.id]: EMBER_THEME.label,
  [IRIS_THEME.id]: IRIS_THEME.label,
};

export function ManageSpacesDialog({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const customThemes = useCustomThemes();
  const envThemes = useEnvironmentThemeDefinitions();
  const customThemeLabels = new Map<string, string>([
    ...customThemes.map((t) => [t.id, t.label] as const),
    ...envThemes.map((t) => [t.id, t.label] as const),
  ]);
  const resolveThemeLabel = (themeId: string): string => {
    const builtIn = BUILT_IN_THEME_LABELS[themeId];
    if (builtIn) return messages(builtIn);
    return customThemeLabels.get(themeId) ?? themeId;
  };
  const { spaces, environmentStatuses } = useSpacesSyncSnapshot();
  const allProjectGroups = useSidebarProjectGroups();
  const { reorderSpaces, deleteSpace, setEnvironmentSyncEnabled } = useSpacesActions();
  const openCreateSpace = useSpacesDialogStore((store) => store.openCreateSpace);
  const openEditSpace = useSpacesDialogStore((store) => store.openEditSpace);
  const [pendingDelete, setPendingDelete] = useState<Space | null>(null);

  const moveSpace = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= spaces.length) return;
    const ids = spaces.map((space) => space.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(nextIndex, 0, moved);
    void reorderSpaces(ids);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    await deleteSpace(id);
  };

  const showSyncSection =
    environmentStatuses.length > 1 ||
    environmentStatuses.some((status) => status.connected && !status.writable);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <DialogPopup className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              <T>Manage spaces</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Organize projects into named workspaces. Deleting a space never deletes its
                projects, repositories, or threads.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-4">
              {spaces.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    <T>No spaces yet. Create one to group related projects together.</T>
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onClose();
                      openCreateSpace();
                    }}
                  >
                    <PlusIcon className="size-3.5" />
                    <T>New space</T>
                  </Button>
                </div>
              ) : (
                <ul className="space-y-1.5" aria-label={gt`Spaces list`}>
                  {spaces.map((space, index) => {
                    const projectCount = countSpaceProjects(space, allProjectGroups);
                    return (
                      <li
                        key={space.id}
                        className="flex items-center gap-2 rounded-lg border border-border/70 px-2.5 py-2"
                      >
                        <SpaceIcon icon={space.icon} color={space.color} className="size-4" />
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-sm font-medium"
                            dir={textDirection(space.name)}
                          >
                            {space.name}
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {space.theme
                              ? gt`${plural(
                                  { count: projectCount },
                                  {
                                    one: part`${{ count: projectCount }} project`,
                                    other: part`${{ count: projectCount }} projects`,
                                  },
                                )} · Theme: ${{ theme: resolveThemeLabel(space.theme) }}`
                              : gt`${plural(
                                  { count: projectCount },
                                  {
                                    one: part`${{ count: projectCount }} project`,
                                    other: part`${{ count: projectCount }} projects`,
                                  },
                                )}`}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            disabled={index === 0}
                            aria-label={gt`Move ${{ space: space.name }} up`}
                            onClick={() => moveSpace(index, -1)}
                          >
                            <ArrowUpIcon className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            disabled={index === spaces.length - 1}
                            aria-label={gt`Move ${{ space: space.name }} down`}
                            onClick={() => moveSpace(index, 1)}
                          >
                            <ArrowDownIcon className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-muted"
                            aria-label={gt`Edit ${{ space: space.name }}`}
                            onClick={() => openEditSpace(space.id)}
                          >
                            <PencilIcon className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost-destructive"
                            aria-label={gt`Delete ${{ space: space.name }}`}
                            onClick={() => setPendingDelete(space)}
                          >
                            <Trash2Icon className="size-3.5" />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {showSyncSection ? (
                <div className="space-y-2 border-t border-border/70 pt-3">
                  <div>
                    <h3 className="text-xs font-medium text-foreground">
                      <T>Environment sync</T>
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        Spaces are saved on this device’s environment. Turn on sync for other
                        environments you own. Anyone with access to a synced environment can see its
                        space names and project lists.
                      </T>
                    </p>
                  </div>
                  <ul className="space-y-1.5">
                    {environmentStatuses.map((status) => (
                      <li
                        key={status.environmentId}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-xs font-medium">{status.label}</span>
                          <Badge size="sm" variant="secondary">
                            {status.excluded ? (
                              <T>Not synced</T>
                            ) : !status.connected ? (
                              <T>Offline</T>
                            ) : !status.writable ? (
                              <T>Read-only</T>
                            ) : (
                              <T>Synced</T>
                            )}
                          </Badge>
                        </div>
                        <Switch
                          size="sm"
                          aria-label={gt`Sync spaces with ${{ environment: status.label }}`}
                          checked={!status.excluded}
                          disabled={status.primary}
                          onCheckedChange={(checked) =>
                            void setEnvironmentSyncEnabled(status.environmentId, checked)
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter className="justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                openCreateSpace();
              }}
            >
              <PlusIcon className="size-3.5" />
              <T>New space</T>
            </Button>
            <Button type="button" onClick={onClose}>
              <T>Done</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingDelete(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Delete <Var>{pendingDelete?.name ?? ""}</Var>?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                This removes the space across your synced devices. All underlying projects, files,
                and threads remain intact under All projects.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              <T>Delete space</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
