import { describe, expect, it } from "bun:test";
import { extractErrorMessage, getErrorStatus } from "./errors";

describe("extractErrorMessage", () => {
  it("prefers response.data.message when non-empty", () => {
    const err = {
      message: "Generic message",
      response: { data: { message: "Invalid credentials" } },
    };
    expect(extractErrorMessage(err, "Fallback")).toBe("Invalid credentials");
  });

  it("falls back to err.message when response.data.message is missing or blank", () => {
    expect(
      extractErrorMessage(
        { message: "Network down", response: { data: { message: "   " } } },
        "Fallback",
      ),
    ).toBe("Network down");
    expect(extractErrorMessage(new Error("Request failed"), "Fallback")).toBe("Request failed");
  });

  it("returns fallback for blank messages or non-object errors", () => {
    expect(extractErrorMessage({ message: "  " }, "Fallback")).toBe("Fallback");
    expect(extractErrorMessage(null, "Fallback")).toBe("Fallback");
    expect(extractErrorMessage("boom", "Fallback")).toBe("Fallback");
    expect(extractErrorMessage(undefined, "Fallback")).toBe("Fallback");
  });
});

describe("getErrorStatus", () => {
  it("returns numeric response.status", () => {
    expect(getErrorStatus({ response: { status: 404 } })).toBe(404);
  });

  it("returns null when response.status is missing or non-numeric", () => {
    expect(getErrorStatus({ response: { status: "404" } })).toBeNull();
    expect(getErrorStatus({ response: {} })).toBeNull();
    expect(getErrorStatus(new Error("boom"))).toBeNull();
    expect(getErrorStatus(null)).toBeNull();
  });
});
