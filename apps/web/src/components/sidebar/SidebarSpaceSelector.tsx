import type { Space } from "@t3tools/contracts";
import { countSpaceProjects } from "@t3tools/client-runtime/state/spaces";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  HouseIcon,
  LayoutGridIcon,
  LayersIcon,
  PencilIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "lucide-react";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { isElectron } from "~/env";
import { navigateHistory, useCanNavigateHistory } from "~/navigationHistory";
import { useSpacesDialogStore } from "~/spacesDialogStore";
import { textDirection } from "~/textDirection";
import { deriveProjectIdentity } from "~/projectIdentity";
import { observeResize } from "~/lib/observeResize";
import { ProjectMonogram } from "../ProjectMonogram";
import { cn } from "~/lib/utils";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SpaceIcon } from "./SpaceIcon";

export interface SidebarSpaceSelectorProps {
  readonly rail: boolean;
  readonly spaces: ReadonlyArray<Space>;
  readonly activeSpace: Space | null;
  readonly allProjectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly attentionSpaceIds: ReadonlySet<string>;
  readonly hasOtherSpaceAttention: boolean;
  readonly onSelectSpace: (spaceId: string | null) => void;
}

function SpaceRailButton({
  space,
  selected,
  attention,
  onSelectSpace,
}: {
  readonly space: Space | null;
  readonly selected: boolean;
  readonly attention: boolean;
  readonly onSelectSpace: SidebarSpaceSelectorProps["onSelectSpace"];
}) {
  const gt = useGT();
  const label = space?.name ?? gt`All projects`;
  const identity = space && !space.icon ? deriveProjectIdentity(space.name) : null;
  const button = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the selected Space in view after shortcut switches and when resizing brings labels back.
  useLayoutEffect(() => {
    const node = button.current;
    if (!selected || !node) return;
    const reveal = () => node.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    return observeResize(node, reveal);
  }, [selected]);

  return (
    <SharedTooltipTrigger
      label={label}
      side="right"
      render={
        <button
          ref={button}
          type="button"
          aria-pressed={selected}
          aria-label={label}
          aria-description={attention ? gt`Needs attention` : undefined}
          onClick={() => onSelectSpace(space?.id ?? null)}
          className={cn(
            "flex min-h-11 w-full shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-2xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            selected
              ? "bg-sidebar-row-active font-medium text-sidebar-foreground shadow-xs ring-1 ring-inset ring-sidebar-border"
              : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
          )}
        />
      }
    >
      <span className="relative flex size-6 items-center justify-center">
        {space === null ? (
          <LayoutGridIcon aria-hidden className="size-[1.125rem]" />
        ) : identity ? (
          <ProjectMonogram
            text={identity.monogram}
            color={space.color ?? identity.color}
            className="size-6"
          />
        ) : (
          <SpaceIcon icon={space.icon} className="size-6" />
        )}
        {attention && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-warning ring-2 ring-sidebar"
          />
        )}
      </span>
      <span
        dir={textDirection(label)}
        className="hidden w-full truncate text-center @min-[15.5rem]:block"
      >
        {space?.name ?? gt`All`}
      </span>
    </SharedTooltipTrigger>
  );
}

function SpaceRail({
  spaces,
  activeSpace,
  attentionSpaceIds,
  hasOtherSpaceAttention,
  onSelectSpace,
  children,
}: SidebarSpaceSelectorProps & { readonly children: ReactNode }) {
  const gt = useGT();
  return (
    <div
      data-space-rail=""
      className="flex w-12 shrink-0 flex-col border-r border-sidebar-border @min-[15.5rem]:w-16"
    >
      <div
        role="group"
        aria-label={gt`Spaces`}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto overscroll-contain px-1 py-2 [scrollbar-width:none]"
      >
        <SpaceRailButton
          space={null}
          selected={activeSpace === null}
          attention={hasOtherSpaceAttention}
          onSelectSpace={onSelectSpace}
        />
        {spaces.map((space) => (
          <SpaceRailButton
            key={space.id}
            space={space}
            selected={activeSpace?.id === space.id}
            attention={attentionSpaceIds.has(space.id)}
            onSelectSpace={onSelectSpace}
          />
        ))}
      </div>
      {children}
    </div>
  );
}

export function SidebarSpaceSelector(props: SidebarSpaceSelectorProps) {
  const { rail, spaces } = props;
  if (spaces.length === 0) return null;
  const menu = <SpaceMenu {...props} />;
  return rail ? <SpaceRail {...props}>{menu}</SpaceRail> : menu;
}

function HistoryMenuItems() {
  const gt = useGT();
  const canGoBack = useCanNavigateHistory("back");
  const canGoForward = useCanNavigateHistory("forward");
  return (
    <>
      <MenuItem disabled={!canGoBack} onClick={() => navigateHistory("back")}>
        <ArrowLeftIcon />
        <MenuItemLabel>{gt`Go back`}</MenuItemLabel>
      </MenuItem>
      <MenuItem disabled={!canGoForward} onClick={() => navigateHistory("forward")}>
        <ArrowRightIcon />
        <MenuItemLabel>{gt`Go forward`}</MenuItemLabel>
      </MenuItem>
    </>
  );
}

function SpaceMenu({
  rail,
  spaces,
  activeSpace,
  allProjectGroups,
  attentionSpaceIds,
  hasOtherSpaceAttention,
  onSelectSpace,
}: SidebarSpaceSelectorProps) {
  const gt = useGT();
  const navigate = useNavigate();
  const open = useSpacesDialogStore((store) => store.switcherOpen);
  const setOpen = useSpacesDialogStore((store) => store.setSwitcherOpen);
  const openCreateSpace = useSpacesDialogStore((store) => store.openCreateSpace);
  const openEditSpace = useSpacesDialogStore((store) => store.openEditSpace);
  const openManageSpaces = useSpacesDialogStore((store) => store.openManageSpaces);

  const pickableNonScratchCount = allProjectGroups.filter(
    (group) => !group.archived && !group.isScratch,
  ).length;
  const activeLabel = activeSpace ? activeSpace.name : gt`All projects`;
  const triggerAriaLabel = activeSpace
    ? gt`Space: ${{ space: activeSpace.name }}`
    : gt`Space: All projects`;

  return (
    <div className={cn("mb-1 flex items-center", rail && "shrink-0 px-1")}>
      <Menu open={open} onOpenChange={setOpen}>
        <SharedTooltipTrigger
          render={
            <MenuTrigger
              render={
                <button
                  type="button"
                  data-testid="sidebar-space-selector"
                  aria-label={rail ? gt`Switch space` : triggerAriaLabel}
                  className={cn(
                    "group/space flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70",
                    rail && "h-11 justify-center text-sidebar-muted-foreground",
                  )}
                />
              }
            />
          }
          label={
            rail
              ? gt`Switch space`
              : hasOtherSpaceAttention
                ? gt`${{ space: activeLabel }}: pending input in another space`
                : activeLabel
          }
          side="right"
        >
          {rail ? (
            <EllipsisIcon aria-hidden className="size-5" />
          ) : (
            <>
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
            </>
          )}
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
          {rail && (
            <>
              <MenuSeparator />
              <MenuItem onClick={() => void navigate({ to: "/" })}>
                <HouseIcon />
                <MenuItemLabel>{gt`T3 Code home`}</MenuItemLabel>
              </MenuItem>
              {isElectron && <HistoryMenuItems />}
            </>
          )}
        </MenuPopup>
      </Menu>
    </div>
  );
}
