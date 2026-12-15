import type { Space } from "@t3tools/contracts";
import { countSpaceProjects } from "@t3tools/client-runtime/state/spaces";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  LayersIcon,
  PencilIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "lucide-react";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useSpacesDialogStore } from "~/spacesDialogStore";
import { textDirection } from "~/textDirection";
import { cn } from "~/lib/utils";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SpaceIcon } from "./SpaceIcon";

export interface SidebarSpaceSelectorProps {
  readonly spaces: ReadonlyArray<Space>;
  readonly activeSpace: Space | null;
  readonly allProjectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly attentionSpaceIds: ReadonlySet<string>;
  readonly hasOtherSpaceAttention: boolean;
  readonly onSelectSpace: (spaceId: string | null) => void;
}

export function SidebarSpaceSelector({
  spaces,
  activeSpace,
  allProjectGroups,
  attentionSpaceIds,
  hasOtherSpaceAttention,
  onSelectSpace,
}: SidebarSpaceSelectorProps) {
  const gt = useGT();
  const open = useSpacesDialogStore((store) => store.switcherOpen);
  const setOpen = useSpacesDialogStore((store) => store.setSwitcherOpen);
  const openCreateSpace = useSpacesDialogStore((store) => store.openCreateSpace);
  const openEditSpace = useSpacesDialogStore((store) => store.openEditSpace);
  const openManageSpaces = useSpacesDialogStore((store) => store.openManageSpaces);

  if (spaces.length === 0) return null;

  const pickableNonScratchCount = allProjectGroups.filter(
    (group) => !group.archived && !group.isScratch,
  ).length;
  const activeLabel = activeSpace ? activeSpace.name : gt`All projects`;
  const triggerAriaLabel = activeSpace
    ? gt`Space: ${{ space: activeSpace.name }}`
    : gt`Space: All projects`;

  return (
    <div className="mb-1 flex items-center">
      <Menu open={open} onOpenChange={setOpen}>
        <SharedTooltipTrigger
          render={
            <MenuTrigger
              render={
                <button
                  type="button"
                  data-testid="sidebar-space-selector"
                  aria-label={triggerAriaLabel}
                  className={cn(
                    "group/space flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70",
                  )}
                />
              }
            />
          }
          label={
            hasOtherSpaceAttention
              ? gt`${{ space: activeLabel }}: pending input in another space`
              : activeLabel
          }
          side="right"
        >
          {activeSpace ? (
            <SpaceIcon icon={activeSpace.icon} color={activeSpace.color} className="size-4" />
          ) : (
            <LayersIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          )}
          <span
            className="min-w-0 flex-1 truncate text-left"
            dir={activeSpace ? textDirection(activeSpace.name) : undefined}
          >
            {activeLabel}
          </span>
          {hasOtherSpaceAttention ? (
            <span
              aria-label={gt`Pending approval in another space`}
              className="size-2 shrink-0 rounded-full bg-warning"
            />
          ) : null}
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 shrink-0 text-sidebar-muted-foreground transition-transform group-data-[popup-open]/space:rotate-180 motion-reduce:transition-none"
          />
        </SharedTooltipTrigger>
        <MenuPopup align="start" className="w-[min(17rem,var(--available-width))]">
          <MenuItem data-testid="space-option-all" onClick={() => onSelectSpace(null)}>
            <LayersIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <MenuItemLabel>
              <T>All projects</T>
            </MenuItemLabel>
            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
              <span>{pickableNonScratchCount}</span>
              {activeSpace === null ? (
                <CheckIcon aria-hidden className="size-3.5 text-foreground" />
              ) : (
                <span className="size-3.5" aria-hidden />
              )}
            </span>
          </MenuItem>
          <MenuSeparator />
          {spaces.map((space) => {
            const isSelected = activeSpace?.id === space.id;
            const projectCount = countSpaceProjects(space, allProjectGroups);
            const hasAttention = attentionSpaceIds.has(space.id);
            return (
              <MenuItem
                key={space.id}
                data-testid={`space-option-${space.id}`}
                onClick={() => onSelectSpace(space.id)}
              >
                <SpaceIcon icon={space.icon} color={space.color} className="size-4" />
                <MenuItemLabel dir={textDirection(space.name)}>{space.name}</MenuItemLabel>
                <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                  {hasAttention ? (
                    <span
                      aria-label={gt`Pending approval`}
                      className="size-2 rounded-full bg-warning"
                    />
                  ) : null}
                  <span>{projectCount}</span>
                  {isSelected ? (
                    <CheckIcon aria-hidden className="size-3.5 text-foreground" />
                  ) : (
                    <span className="size-3.5" aria-hidden />
                  )}
                </span>
              </MenuItem>
            );
          })}
          <MenuSeparator />
          {activeSpace ? (
            <MenuItem
              data-testid="space-action-edit-active"
              onClick={() => openEditSpace(activeSpace.id)}
            >
              <PencilIcon aria-hidden className="size-4 shrink-0" />
              <MenuItemLabel>{gt`Edit ${{ space: activeSpace.name }}`}</MenuItemLabel>
            </MenuItem>
          ) : null}
          <MenuItem data-testid="space-action-new" onClick={() => openCreateSpace()}>
            <PlusIcon aria-hidden className="size-4 shrink-0" />
            <MenuItemLabel>
              <T>New space</T>
            </MenuItemLabel>
          </MenuItem>
          <MenuItem data-testid="space-action-manage" onClick={() => openManageSpaces()}>
            <SlidersHorizontalIcon aria-hidden className="size-4 shrink-0" />
            <MenuItemLabel>
              <T>Manage spaces</T>
            </MenuItemLabel>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}
