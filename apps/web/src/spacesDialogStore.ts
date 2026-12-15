import { create } from "zustand";

export type SpaceEditorRequest =
  | {
      readonly mode: "create";
      readonly initialProjectKeys?: ReadonlyArray<string>;
      readonly initialIncludeNoProject?: boolean;
    }
  | {
      readonly mode: "edit";
      readonly spaceId: string;
    };

interface SpacesDialogStore {
  editor: SpaceEditorRequest | null;
  managerOpen: boolean;
  switcherOpen: boolean;
  openCreateSpace: (options?: {
    readonly initialProjectKeys?: ReadonlyArray<string>;
    readonly initialIncludeNoProject?: boolean;
  }) => void;
  openEditSpace: (spaceId: string) => void;
  closeEditor: () => void;
  openManageSpaces: () => void;
  closeManageSpaces: () => void;
  setSwitcherOpen: (open: boolean) => void;
  requestOpenSwitcher: () => void;
}

export const useSpacesDialogStore = create<SpacesDialogStore>((set) => ({
  editor: null,
  managerOpen: false,
  switcherOpen: false,
  openCreateSpace: (options) =>
    set({
      editor: {
        mode: "create",
        ...(options?.initialProjectKeys ? { initialProjectKeys: options.initialProjectKeys } : {}),
        ...(options?.initialIncludeNoProject !== undefined
          ? { initialIncludeNoProject: options.initialIncludeNoProject }
          : {}),
      },
    }),
  openEditSpace: (spaceId) => set({ editor: { mode: "edit", spaceId } }),
  closeEditor: () => set({ editor: null }),
  openManageSpaces: () => set({ managerOpen: true }),
  closeManageSpaces: () => set({ managerOpen: false }),
  setSwitcherOpen: (open) => set({ switcherOpen: open }),
  requestOpenSwitcher: () => set({ switcherOpen: true }),
}));
