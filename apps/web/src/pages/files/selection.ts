import type { FileListItem } from "@health-vitals/contracts";

type FileIdItem = Pick<FileListItem, "id">;

export interface SelectionState {
  selectedCount: number;
  allSelected: boolean;
  someSelected: boolean;
  isIndeterminate: boolean;
}

export function getSelectedVisibleIds(
  selectedIds: ReadonlySet<string>,
  visibleFiles: readonly FileIdItem[],
): string[] {
  if (selectedIds.size === 0 || visibleFiles.length === 0) {
    return [];
  }
  return visibleFiles.filter((file) => selectedIds.has(file.id)).map((file) => file.id);
}

export function getSelectionState(
  selectedIds: ReadonlySet<string>,
  visibleFiles: readonly FileIdItem[],
): SelectionState {
  const total = visibleFiles.length;
  const selectedCount = getSelectedVisibleIds(selectedIds, visibleFiles).length;
  const allSelected = total > 0 && selectedCount === total;
  const someSelected = selectedCount > 0;
  return {
    selectedCount,
    allSelected,
    someSelected,
    isIndeterminate: someSelected && !allSelected,
  };
}

export function toggleFileSelection(selectedIds: ReadonlySet<string>, fileId: string): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(fileId)) {
    next.delete(fileId);
  } else {
    next.add(fileId);
  }
  return next;
}

export function toggleSelectAll(
  selectedIds: ReadonlySet<string>,
  visibleFiles: readonly FileIdItem[],
): Set<string> {
  const state = getSelectionState(selectedIds, visibleFiles);
  if (state.allSelected) {
    return new Set<string>();
  }
  return new Set(visibleFiles.map((file) => file.id));
}

export function pruneSelection(
  selectedIds: ReadonlySet<string>,
  visibleFiles: readonly FileIdItem[],
): Set<string> {
  if (selectedIds.size === 0) {
    return new Set<string>();
  }
  const visibleIdSet = new Set(visibleFiles.map((file) => file.id));
  const next = new Set<string>();
  for (const id of selectedIds) {
    if (visibleIdSet.has(id)) {
      next.add(id);
    }
  }
  return next;
}
