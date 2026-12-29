import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { createUser, setupDom } from "@/test/dom";
import { Modal } from "./Modal";

setupDom();

describe("Modal", () => {
  it("renders nothing and leaves body overflow untouched when closed", () => {
    document.body.style.overflow = "auto";
    const view = render(
      <Modal isOpen={false} onClose={() => {}} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Hidden modal</h2>
      </Modal>,
    );

    expect(view.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("locks body scroll while open and restores previous overflow on close", () => {
    document.body.style.overflow = "auto";

    const view = render(
      <Modal isOpen onClose={() => {}} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Scroll lock</h2>
        <button type="button">Action</button>
      </Modal>,
    );

    const dialog = view.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe("modal-title");
    expect(document.body.style.overflow).toBe("hidden");

    view.rerender(
      <Modal isOpen={false} onClose={() => {}} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Scroll lock</h2>
        <button type="button">Action</button>
      </Modal>,
    );

    expect(document.body.style.overflow).toBe("auto");
  });

  it("closes on Escape and backdrop click when closeDisabled is false", async () => {
    const user = createUser();
    const onClose = mock(() => {});

    const view = render(
      <Modal isOpen onClose={onClose} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Closable</h2>
        <button type="button">Inside</button>
      </Modal>,
    );

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(view.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("ignores Escape and backdrop click when closeDisabled is true", async () => {
    const user = createUser();
    const onClose = mock(() => {});

    const view = render(
      <Modal isOpen closeDisabled onClose={onClose} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Locked</h2>
        <button type="button">Busy</button>
      </Modal>,
    );

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    const backdrop = view.getByRole("button", { name: "Close dialog" }) as HTMLButtonElement;
    expect(backdrop.disabled).toBe(true);
    await user.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("traps Tab and Shift+Tab focus within the dialog", () => {
    const view = render(
      <div>
        <button type="button">Outside trigger</button>
        <Modal isOpen onClose={() => {}} titleId="modal-title" closeLabel="Close dialog">
          <h2 id="modal-title">Focus trap</h2>
          <button type="button">First</button>
          <input aria-label="Middle input" />
          <button type="button">Last</button>
        </Modal>
      </div>,
    );

    const first = view.getByRole("button", { name: "First" });
    const last = view.getByRole("button", { name: "Last" });
    const outside = view.getByRole("button", { name: "Outside trigger" });

    // Initial focus moves to the first focusable element inside the modal
    expect(document.activeElement).toBe(first);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab from last wraps back to first
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(first);

    // Tab when focus escapes outside pulls focus back to first
    outside.focus();
    expect(document.activeElement).toBe(outside);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(first);

    // Shift+Tab when focus is outside pulls focus back to last
    outside.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("focuses the dialog container itself when there are no focusable children", () => {
    const view = render(
      <Modal isOpen onClose={() => {}} titleId="modal-title" closeLabel="Close dialog">
        <h2 id="modal-title">Empty dialog</h2>
        <p>Read-only content</p>
      </Modal>,
    );

    const dialog = view.getByRole("dialog");
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(dialog);
  });

  it("returns focus to the trigger element when closed", async () => {
    const user = createUser();

    function ControlledModal() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open modal
          </button>
          <Modal
            isOpen={open}
            onClose={() => setOpen(false)}
            titleId="modal-title"
            closeLabel="Close dialog"
          >
            <h2 id="modal-title">Return focus</h2>
            <button type="button" onClick={() => setOpen(false)}>
              Confirm
            </button>
          </Modal>
        </div>
      );
    }

    const view = render(<ControlledModal />);
    const trigger = view.getByRole("button", { name: "Open modal" });

    await user.click(trigger);
    const confirm = view.getByRole("button", { name: "Confirm" });
    expect(document.activeElement).toBe(confirm);

    await user.click(confirm);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
