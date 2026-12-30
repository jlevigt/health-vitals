import { describe, expect, it } from "bun:test";
import {
  getSelectedVisibleIds,
  getSelectionState,
  pruneSelection,
  toggleFileSelection,
  toggleSelectAll,
} from "./selection";

const files = [{ id: "file-1" }, { id: "file-2" }, { id: "file-3" }];

describe("files selection helpers", () => {
  it("computes empty, partial (indeterminate), and full selection states", () => {
    expect(getSelectionState(new Set(), files)).toEqual({
      selectedCount: 0,
      allSelected: false,
      someSelected: false,
      isIndeterminate: false,
    });

    expect(getSelectionState(new Set(["file-1"]), files)).toEqual({
      selectedCount: 1,
      allSelected: false,
      someSelected: true,
      isIndeterminate: true,
    });

    expect(getSelectionState(new Set(["file-1", "file-2", "file-3"]), files)).toEqual({
      selectedCount: 3,
      allSelected: true,
      someSelected: true,
      isIndeterminate: false,
    });
  });

  it("ignores stale IDs not present in visible files", () => {
    const selected = new Set(["file-2", "deleted-id"]);
    expect(getSelectedVisibleIds(selected, files)).toEqual(["file-2"]);
    expect(getSelectionState(selected, files).selectedCount).toBe(1);
    expect([...pruneSelection(selected, files)]).toEqual(["file-2"]);
  });

  it("toggles single file selection without mutating input set", () => {
    const initial = new Set(["file-1"]);
    const added = toggleFileSelection(initial, "file-2");
    expect([...added]).toEqual(["file-1", "file-2"]);
    expect([...initial]).toEqual(["file-1"]);

    const removed = toggleFileSelection(added, "file-1");
    expect([...removed]).toEqual(["file-2"]);
  });

  it("toggles select all from empty or partial to all, and from all to empty", () => {
    expect([...toggleSelectAll(new Set(), files)]).toEqual(["file-1", "file-2", "file-3"]);
    expect([...toggleSelectAll(new Set(["file-1"]), files)]).toEqual([
      "file-1",
      "file-2",
      "file-3",
    ]);
    expect([...toggleSelectAll(new Set(["file-1", "file-2", "file-3"]), files)]).toEqual([]);
  });
});
