import { beforeEach, describe, expect, it, spyOn } from "bun:test";
import type { FileListItem } from "@health-vitals/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { filesApi } from "@/api/files";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { createUser, setupDom } from "@/test/dom";
import { FilesPage } from "./FilesPage";

setupDom();

const SAMPLE_FILES: FileListItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    filename: "lipid-panel.pdf",
    status: "SUCCEEDED",
    created_at: "2026-11-10T12:00:00.000Z",
    processed_at: "2026-11-10T12:01:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    filename: "glucose-panel.pdf",
    status: "FAILED_TERMINAL",
    created_at: "2026-11-09T12:00:00.000Z",
    processed_at: null,
  },
];

async function renderFilesPage(language: SupportedLanguage = "en-US") {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...I18N_NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={instance}>
          <FilesPage />
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("FilesPage bulk selection and actions", () => {
  beforeEach(() => {
    spyOn(filesApi, "listFilesPage").mockResolvedValue({
      files: [...SAMPLE_FILES],
      next_cursor: null,
      has_more: false,
    });
  });

  it("supports row selection, indeterminate select-all state, and clearing selection", async () => {
    const user = createUser();
    const view = await renderFilesPage();

    const firstCheckbox = (await view.findByRole("checkbox", {
      name: "Select lipid-panel.pdf",
    })) as HTMLInputElement;
    const selectAllCheckbox = view.getByRole("checkbox", {
      name: "Select all files",
    }) as HTMLInputElement;

    expect(view.queryByRole("toolbar", { name: "Bulk file actions" })).toBeNull();
    expect(selectAllCheckbox.indeterminate).toBe(false);

    await user.click(firstCheckbox);
    expect(firstCheckbox.checked).toBe(true);
    expect(selectAllCheckbox.indeterminate).toBe(true);
    expect(selectAllCheckbox.getAttribute("aria-checked")).toBe("mixed");
    expect(view.getByRole("toolbar", { name: "Bulk file actions" })).toBeTruthy();
    expect(view.getByText("1 file selected")).toBeTruthy();

    await user.click(selectAllCheckbox);
    expect(selectAllCheckbox.checked).toBe(true);
    expect(selectAllCheckbox.indeterminate).toBe(false);
    expect(view.getByText("2 files selected")).toBeTruthy();

    await user.click(view.getByRole("button", { name: "Clear selection" }));
    expect(view.queryByRole("toolbar", { name: "Bulk file actions" })).toBeNull();
    expect(selectAllCheckbox.checked).toBe(false);
  });

  it("confirms bulk delete, removes deleted files from UI, and displays feedback", async () => {
    const bulkDeleteSpy = spyOn(filesApi, "bulkDeleteFiles").mockResolvedValue({
      deleted_ids: [SAMPLE_FILES[0].id, SAMPLE_FILES[1].id],
      not_found_ids: [],
    });
    const user = createUser();
    const view = await renderFilesPage();

    const selectAllCheckbox = await view.findByRole("checkbox", { name: "Select all files" });
    await user.click(selectAllCheckbox);
    await user.click(view.getByRole("button", { name: "Delete selected" }));

    expect(view.getByRole("dialog")).toBeTruthy();
    expect(view.getByText("Delete selected files?")).toBeTruthy();

    const listSpy = spyOn(filesApi, "listFilesPage").mockResolvedValue({
      files: [],
      next_cursor: null,
      has_more: false,
    });
    await user.click(view.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(bulkDeleteSpy).toHaveBeenCalledWith([SAMPLE_FILES[0].id, SAMPLE_FILES[1].id]);
    });
    expect(await view.findByText("2 files deleted.")).toBeTruthy();
    expect(view.queryByRole("toolbar", { name: "Bulk file actions" })).toBeNull();
    listSpy.mockRestore();
    bulkDeleteSpy.mockRestore();
  });

  it("confirms bulk reprocess and surfaces partial skipped feedback", async () => {
    const bulkReprocessSpy = spyOn(filesApi, "bulkReprocessFiles").mockResolvedValue({
      queued_ids: [SAMPLE_FILES[0].id],
      skipped_ids: [SAMPLE_FILES[1].id],
    });
    const user = createUser();
    const view = await renderFilesPage();

    const selectAllCheckbox = await view.findByRole("checkbox", { name: "Select all files" });
    await user.click(selectAllCheckbox);
    await user.click(view.getByRole("button", { name: "Reprocess selected" }));

    expect(view.getByRole("dialog")).toBeTruthy();
    expect(view.getByText("Reprocess selected files?")).toBeTruthy();

    const listSpy = spyOn(filesApi, "listFilesPage").mockResolvedValue({
      files: [{ ...SAMPLE_FILES[0], status: "QUEUED", processed_at: null }, SAMPLE_FILES[1]],
      next_cursor: null,
      has_more: false,
    });
    await user.click(view.getByRole("button", { name: "Reprocess" }));

    await waitFor(() => {
      expect(bulkReprocessSpy).toHaveBeenCalledWith([SAMPLE_FILES[0].id, SAMPLE_FILES[1].id]);
    });
    expect(
      await view.findByText("1 queued for reprocessing, 1 skipped. (glucose-panel.pdf)"),
    ).toBeTruthy();
    listSpy.mockRestore();
    bulkReprocessSpy.mockRestore();
  });

  it("disables bulk reprocess when only actively processing files are selected and filters by status", async () => {
    const processingFile: FileListItem = {
      id: "44444444-4444-4444-8444-444444444444",
      filename: "active-processing.pdf",
      status: "PROCESSING",
      created_at: "2026-11-11T12:00:00.000Z",
      processed_at: null,
    };
    const listSpy = spyOn(filesApi, "listFilesPage").mockResolvedValue({
      files: [...SAMPLE_FILES, processingFile],
      next_cursor: null,
      has_more: false,
    });

    const user = createUser();
    const view = await renderFilesPage();

    const activeCheckbox = await view.findByRole("checkbox", {
      name: "Select active-processing.pdf",
    });
    await user.click(activeCheckbox);
    const reprocessButton = view.getByRole("button", {
      name: "Reprocess selected",
    }) as HTMLButtonElement;
    expect(reprocessButton.disabled).toBe(true);

    // Filter to failed only
    await user.click(view.getByRole("button", { name: "Failed" }));
    expect(view.getByText("glucose-panel.pdf")).toBeTruthy();
    expect(view.queryByText("lipid-panel.pdf")).toBeNull();
    listSpy.mockRestore();
  });

  it("supports inline reprocess on a failed file row with recovery hint", async () => {
    const bulkReprocessSpy = spyOn(filesApi, "bulkReprocessFiles").mockResolvedValue({
      queued_ids: [SAMPLE_FILES[1].id],
      skipped_ids: [],
    });
    const user = createUser();
    const view = await renderFilesPage();

    expect(
      await view.findByText("Extraction failed. Try reprocessing or uploading a clearer PDF."),
    ).toBeTruthy();

    const listSpy = spyOn(filesApi, "listFilesPage").mockResolvedValue({
      files: [SAMPLE_FILES[0], { ...SAMPLE_FILES[1], status: "QUEUED", processed_at: null }],
      next_cursor: null,
      has_more: false,
    });
    await user.click(view.getByRole("button", { name: "Reprocess file: glucose-panel.pdf" }));

    await waitFor(() => {
      expect(bulkReprocessSpy).toHaveBeenCalledWith([SAMPLE_FILES[1].id]);
    });
    expect(await view.findByText("1 file queued for reprocessing.")).toBeTruthy();
    listSpy.mockRestore();
    bulkReprocessSpy.mockRestore();
  });

  it("loads additional cursor-paginated pages via Load more files", async () => {
    const page2File: FileListItem = {
      id: "33333333-3333-4333-8333-333333333333",
      filename: "thyroid-panel.pdf",
      status: "SUCCEEDED",
      created_at: "2026-10-01T12:00:00.000Z",
      processed_at: "2026-10-01T12:01:00.000Z",
    };

    const pageSpy = spyOn(filesApi, "listFilesPage").mockImplementation(async (params) => {
      if (params?.cursor === "cursor-page-2") {
        return { files: [page2File], next_cursor: null, has_more: false };
      }
      return { files: [...SAMPLE_FILES], next_cursor: "cursor-page-2", has_more: true };
    });

    const user = createUser();
    const view = await renderFilesPage();

    expect(await view.findByText("lipid-panel.pdf")).toBeTruthy();
    const loadMoreBtn = await view.findByRole("button", { name: "Load more files" });
    await user.click(loadMoreBtn);

    expect(await view.findByText("thyroid-panel.pdf")).toBeTruthy();
    expect(pageSpy).toHaveBeenCalledWith({ cursor: "cursor-page-2" });
    expect(view.queryByRole("button", { name: "Load more files" })).toBeNull();
    pageSpy.mockRestore();
  });
});
