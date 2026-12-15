import { useSpaces } from "~/hooks/useSpaces";
import { useSpacesDialogStore } from "~/spacesDialogStore";
import { ManageSpacesDialog } from "./ManageSpacesDialog";
import { SpaceEditorDialog } from "./SpaceEditorDialog";

export function SpacesDialogHost() {
  const spaces = useSpaces();
  const editor = useSpacesDialogStore((store) => store.editor);
  const managerOpen = useSpacesDialogStore((store) => store.managerOpen);
  const closeEditor = useSpacesDialogStore((store) => store.closeEditor);
  const closeManageSpaces = useSpacesDialogStore((store) => store.closeManageSpaces);

  const editingSpace =
    editor?.mode === "edit" ? (spaces.find((space) => space.id === editor.spaceId) ?? null) : null;

  return (
    <>
      {editor !== null ? (
        <SpaceEditorDialog
          key={editor.mode === "edit" ? `edit:${editor.spaceId}` : "create"}
          open
          mode={editor.mode}
          editingSpace={editingSpace}
          existingSpaces={spaces}
          initialProjectKeys={editor.mode === "create" ? editor.initialProjectKeys : undefined}
          initialIncludeNoProject={
            editor.mode === "create" ? editor.initialIncludeNoProject : undefined
          }
          onClose={closeEditor}
        />
      ) : null}
      {managerOpen ? <ManageSpacesDialog open onClose={closeManageSpaces} /> : null}
    </>
  );
}
