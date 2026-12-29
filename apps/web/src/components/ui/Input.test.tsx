import { describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createUser, setupDom } from "@/test/dom";
import { Input } from "./Input";

setupDom();

describe("Input", () => {
  it("renders without aria-invalid or adornment wrapper by default", () => {
    const view = render(<Input aria-label="Email" placeholder="name@example.com" />);
    const input = view.getByLabelText("Email");

    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.className).not.toContain("pr-11");
    expect(input.className).toContain("border-outline");
    expect(view.container.firstElementChild).toBe(input);
  });

  it("sets aria-invalid and error styles when error is true", () => {
    const view = render(<Input aria-label="Email" error />);
    const input = view.getByLabelText("Email");

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.className).toContain("border-error");
  });

  it("renders interactive endAdornment alongside input and reserves right padding", async () => {
    const user = createUser();
    const onToggle = mock(() => {});

    const view = render(
      <Input
        aria-label="Password"
        type="password"
        endAdornment={
          <button type="button" onClick={onToggle}>
            Show
          </button>
        }
      />,
    );

    const input = view.getByLabelText("Password");
    const toggle = view.getByRole("button", { name: "Show" });

    expect(input.className).toContain("pr-11");
    expect(input.parentElement?.className).toContain("relative");
    expect(input.parentElement?.contains(toggle)).toBe(true);

    await user.type(input, "s3cr3t");
    expect((input as HTMLInputElement).value).toBe("s3cr3t");

    await user.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
