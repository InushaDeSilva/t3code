import type { ProjectIconColor, ProjectIconOverride, Space } from "@t3tools/contracts";
import { SPACE_NAME_MAX_LENGTH } from "@t3tools/contracts";
import {
  canonicalSpaceProjectKeyForGroup,
  isProjectGroupInSpace,
  spaceNameError,
} from "@t3tools/client-runtime/state/spaces";
import {
  groupIconFallbacks,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { lazy, Suspense, useId, useState } from "react";

import { useCustomThemes } from "~/hooks/useCustomThemes";
import { useEnvironmentThemeDefinitions } from "~/hooks/useEnvironmentTheme";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useSpacesActions } from "~/hooks/useSpaces";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { EMBER_THEME, GROVE_THEME, IRIS_THEME, OCEAN_THEME, T3_CHAT_THEME } from "~/themePalette";
import { textDirection } from "~/textDirection";
import { cn } from "~/lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
import { useEnvironmentMachines, usePrimaryEnvironmentId } from "~/state/environments";
import { projectGroupsSpanEnvironments } from "~/sidebarProjectGrouping";
import { SpaceIcon } from "../sidebar/SpaceIcon";
import { initialProjectIconDraft, projectIconFromDraft } from "../settings/ProjectIconPickerDialog";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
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
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";

const LazyProjectIconPicker = lazy(() =>
  import("../settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPicker,
  })),
);

const INHERIT_THEME_VALUE = "__inherit__";

const BUILT_IN_SPACE_THEMES = [
  { id: "light", label: msg("T3 Code Light") },
  { id: "dark", label: msg("T3 Code Dark") },
  { id: T3_CHAT_THEME.id, label: T3_CHAT_THEME.label },
  { id: GROVE_THEME.id, label: GROVE_THEME.label },
  { id: OCEAN_THEME.id, label: OCEAN_THEME.label },
  { id: EMBER_THEME.id, label: EMBER_THEME.label },
  { id: IRIS_THEME.id, label: IRIS_THEME.label },
] as const;

export function SpaceEditorDialog({
  open,
  mode,
  editingSpace,
  existingSpaces,
  initialProjectKeys,
  initialIncludeNoProject,
  onClose,
}: {
  readonly open: boolean;
  readonly mode: "create" | "edit";
  readonly editingSpace: Space | null;
  readonly existingSpaces: ReadonlyArray<Space>;
  readonly initialProjectKeys?: ReadonlyArray<string> | undefined;
  readonly initialIncludeNoProject?: boolean | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const nameInputId = useId();
  const errorId = useId();
  const noProjectSwitchId = useId();
  const allProjectGroups = useSidebarProjectGroups();
  const pickableProjects = pickableProjectGroups(allProjectGroups).filter(
    (group) => !group.isScratch,
  );
  const showEnvironments = projectGroupsSpanEnvironments(pickableProjects);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentMachineById = useEnvironmentMachines();
  const customThemes = useCustomThemes();
  const environmentThemes = useEnvironmentThemeDefinitions();
  const { createSpace, saveSpaceWithProjects, deleteSpace } = useSpacesActions();

  const [name, setName] = useState(() => editingSpace?.name ?? "");
  const [color, setColor] = useState<ProjectIconColor | null>(() => editingSpace?.color ?? "blue");
  const [icon, setIcon] = useState<ProjectIconOverride | null>(() => editingSpace?.icon ?? null);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [iconDraft, setIconDraft] = useState(() =>
    initialProjectIconDraft(editingSpace?.icon ?? undefined, editingSpace?.name || "S"),
  );
  const [theme, setTheme] = useState<string>(() => editingSpace?.theme ?? INHERIT_THEME_VALUE);
  const [includeNoProject, setIncludeNoProject] = useState(
    () => editingSpace?.includeNoProject ?? initialIncludeNoProject ?? false,
  );
  const [selectedGroupKeys, setSelectedGroupKeys] = useState<ReadonlySet<string>>(() => {
    if (editingSpace) {
      return new Set(
        pickableProjects
          .filter((group) => isProjectGroupInSpace(editingSpace, group))
          .map((group) => group.projectKey),
      );
    }
    return new Set(initialProjectKeys ?? []);
  });
  const [projectFilter, setProjectFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const nameError = spaceNameError(name, existingSpaces, editingSpace?.id, messages);
  const normalizedFilter = projectFilter.trim().toLocaleLowerCase();
  const visibleProjects = normalizedFilter
    ? pickableProjects.filter((group) =>
        group.displayName.toLocaleLowerCase().includes(normalizedFilter),
      )
    : pickableProjects;

  const extraThemes = [...customThemes, ...environmentThemes].filter(
    (candidate, index, list) =>
      list.findIndex((item) => item.id === candidate.id) === index &&
      !BUILT_IN_SPACE_THEMES.some((builtIn) => builtIn.id === candidate.id),
  );
  const themeExists =
    theme === INHERIT_THEME_VALUE ||
    BUILT_IN_SPACE_THEMES.some((t) => t.id === theme) ||
    extraThemes.some((t) => t.id === theme);
  const selectedThemeLabel = (() => {
    if (theme === INHERIT_THEME_VALUE) return gt`Inherit app theme`;
    const builtIn = BUILT_IN_SPACE_THEMES.find((item) => item.id === theme);
    if (builtIn) return messages(builtIn.label);
    const extra = extraThemes.find((item) => item.id === theme);
    if (extra) return extra.label;
    return gt`Unavailable theme (${{ theme }})`;
  })();

  const toggleProjectGroup = (groupKey: string) => {
    setSelectedGroupKeys((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (nameError || saving) return;
    setSaving(true);
    const resolvedTheme = theme === INHERIT_THEME_VALUE ? null : theme;
    if (mode === "edit" && editingSpace) {
      await saveSpaceWithProjects({
        spaceId: editingSpace.id,
        name: name.trim(),
        icon,
        color,
        theme: resolvedTheme,
        includeNoProject,
        // Only the groups shown as checkboxes; hidden (archived) members must stay untouched.
        allGroups: pickableProjects,
        selectedGroupKeys,
      });
    } else {
      const canonicalKeys = pickableProjects
        .filter((group) => selectedGroupKeys.has(group.projectKey))
        .flatMap((group) => {
          const key = canonicalSpaceProjectKeyForGroup(group);
          return key ? [key] : [];
        });
      await createSpace({
        name: name.trim(),
        icon,
        color,
        theme: resolvedTheme,
        includeNoProject,
        projectKeys: canonicalKeys,
        activate: true,
      });
    }
    setSaving(false);
    onClose();
  };

  const handleDeleteConfirm = async () => {
    if (!editingSpace) return;
    setConfirmDeleteOpen(false);
    await deleteSpace(editingSpace.id);
    onClose();
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <DialogPopup className="max-w-lg">
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSubmit();
            }}
          >
            <DialogHeader>
              <DialogTitle>{mode === "edit" ? <T>Edit space</T> : <T>New space</T>}</DialogTitle>
              <DialogDescription>
                <T>
                  Group related projects into a switchable workspace. Spaces sync across your
                  connected devices while each device keeps its own active space.
                </T>
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor={nameInputId}>
                    <T>Name</T>
                  </Label>
                  <div className="flex items-center gap-2">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40">
                      <SpaceIcon icon={icon} color={color} className="size-4" />
                    </div>
                    <Input
                      id={nameInputId}
                      dir="auto"
                      autoFocus
                      value={name}
                      maxLength={SPACE_NAME_MAX_LENGTH}
                      placeholder={gt`e.g. Work, Personal, Open source`}
                      aria-invalid={Boolean(name.length > 0 && nameError)}
                      aria-describedby={name.length > 0 && nameError ? errorId : undefined}
                      onChange={(event) => setName(event.currentTarget.value)}
                    />
                  </div>
                  {name.length > 0 && nameError ? (
                    <p id={errorId} className="text-xs text-destructive-foreground">
                      {nameError}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label render={<div />}>
                      <T>Color & icon</T>
                    </Label>
                    <div className="flex items-center gap-1">
                      {icon ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost-muted"
                          onClick={() => setIcon(null)}
                        >
                          <T>Use color dot</T>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setShowIconPicker((prev) => !prev)}
                      >
                        {showIconPicker ? <T>Hide icon picker</T> : <T>Choose icon…</T>}
                      </Button>
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label={gt`Space color`}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {PROJECT_ICON_COLORS.map((entry) => {
                      const isSelected = color === entry.value;
                      return (
                        <button
                          key={entry.value}
                          type="button"
                          aria-label={messages(entry.label)}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setColor(entry.value);
                            if (icon && icon.kind !== "emoji") {
                              setIcon({ ...icon, color: entry.value });
                            }
                          }}
                          className={cn(
                            "flex size-6 cursor-pointer items-center justify-center rounded-full border transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
                            isSelected
                              ? "border-foreground ring-1 ring-inset ring-foreground"
                              : "border-transparent",
                          )}
                        >
                          <span className={cn("size-4 rounded-full", entry.swatchClassName)} />
                        </button>
                      );
                    })}
                  </div>
                  {showIconPicker ? (
                    <div className="rounded-lg border border-border/70 p-3">
                      <Suspense
                        fallback={
                          <p className="text-xs text-muted-foreground">
                            <T>Loading icons…</T>
                          </p>
                        }
                      >
                        <LazyProjectIconPicker
                          draft={iconDraft}
                          savedIcon={icon?.kind === "lucide" ? icon.name : null}
                          preview={null}
                          onDraftChange={(next) => {
                            setIconDraft(next);
                            setIcon(projectIconFromDraft(next) ?? null);
                          }}
                        />
                      </Suspense>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label render={<div />}>
                    <T>Theme</T>
                  </Label>
                  <Select
                    value={theme}
                    onValueChange={(value) => {
                      if (typeof value === "string") setTheme(value);
                    }}
                  >
                    <SelectTrigger aria-label={gt`Space theme`}>
                      <SelectValue>{selectedThemeLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value={INHERIT_THEME_VALUE}>
                        <T>Inherit app theme</T>
                      </SelectItem>
                      {BUILT_IN_SPACE_THEMES.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {messages(item.label)}
                        </SelectItem>
                      ))}
                      {extraThemes.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.label}
                        </SelectItem>
                      ))}
                      {!themeExists ? (
                        <SelectItem value={theme}>
                          <T>
                            Unavailable theme (<Var>{theme}</Var>)
                          </T>
                        </SelectItem>
                      ) : null}
                    </SelectPopup>
                  </Select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label render={<div />}>
                      <T>Projects</T>
                    </Label>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {gt`${{ count: selectedGroupKeys.size }} selected`}
                    </span>
                  </div>
                  {pickableProjects.length > 5 ? (
                    <div className="flex items-center gap-2">
                      <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      <Input
                        value={projectFilter}
                        placeholder={gt`Filter projects…`}
                        aria-label={gt`Filter projects`}
                        onChange={(event) => setProjectFilter(event.currentTarget.value)}
                      />
                    </div>
                  ) : null}
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 p-1">
                    {visibleProjects.length === 0 ? (
                      <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                        {pickableProjects.length === 0 ? (
                          <T>No projects added yet.</T>
                        ) : (
                          <T>No matching projects.</T>
                        )}
                      </p>
                    ) : (
                      visibleProjects.map((project) => {
                        const checked = selectedGroupKeys.has(project.projectKey);
                        return (
                          <button
                            key={project.projectKey}
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            onClick={() => toggleProjectGroup(project.projectKey)}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <span
                              aria-hidden
                              className={cn(
                                "flex size-4 shrink-0 items-center justify-center rounded border",
                                checked
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-input bg-background",
                              )}
                            >
                              {checked ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
                            </span>
                            <ProjectFavicon
                              project={project}
                              fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
                              className="size-4 shrink-0"
                              defer
                            />
                            <span
                              className="min-w-0 flex-1 truncate"
                              dir={textDirection(project.displayName)}
                            >
                              {project.displayName}
                            </span>
                            {showEnvironments ? (
                              <ProjectEnvironmentBadge
                                group={project}
                                primaryEnvironmentId={primaryEnvironmentId}
                                machineByEnvironmentId={environmentMachineById}
                              />
                            ) : null}
                          </button>
                        );
                      })
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2">
                    <div className="min-w-0">
                      <Label htmlFor={noProjectSwitchId}>
                        <T>Include “No project” threads</T>
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        <T>Show scratch threads without a project when this space is active.</T>
                      </p>
                    </div>
                    <Switch
                      id={noProjectSwitchId}
                      checked={includeNoProject}
                      onCheckedChange={setIncludeNoProject}
                    />
                  </div>
                </div>
              </div>
            </DialogPanel>
            <DialogFooter className="justify-between">
              <div>
                {mode === "edit" && editingSpace ? (
                  <Button
                    type="button"
                    variant="destructive-outline"
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    <Trash2Icon className="size-3.5" />
                    <T>Delete space</T>
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  <T>Cancel</T>
                </Button>
                <Button type="submit" disabled={nameError !== null || saving}>
                  {mode === "edit" ? <T>Save</T> : <T>Create space</T>}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Delete <Var>{editingSpace?.name ?? ""}</Var>?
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
            <Button variant="destructive" onClick={() => void handleDeleteConfirm()}>
              <T>Delete space</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
