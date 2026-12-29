import { describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createUser, setupDom } from "@/test/dom";
import { Button } from "./Button";

setupDom();

describe("Button", () => {
  it("invokes onClick when enabled and defaults to type='button'", async () => {
    const user = createUser();
    const onClick = mock(() => {});
    const view = render(<Button onClick={onClick}>Save</Button>);

    const button = view.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("button");
    expect((button as HTMLButtonElement).disabled).toBe(false);

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("supports overriding type attribute", () => {
    const view = render(<Button type="submit">Submit</Button>);
    expect(view.getByRole("button", { name: "Submit" }).getAttribute("type")).toBe("submit");
  });

  it("prevents clicks when disabled", async () => {
    const user = createUser();
    const onClick = mock(() => {});
    const view = render(
      <Button disabled onClick={onClick}>
        Delete
      </Button>,
    );

    const button = view.getByRole("button", { name: "Delete" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("disables button, renders spinner, and blocks clicks when loading", async () => {
    const user = createUser();
    const onClick = mock(() => {});
    const view = render(
      <Button loading onClick={onClick}>
        Uploading
      </Button>,
    );

    const button = view.getByRole("button", { name: "Uploading" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    const spinner = button.querySelector("svg");
    expect(spinner).not.toBeNull();
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
