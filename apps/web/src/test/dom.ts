import { afterAll, afterEach, beforeAll } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const actEnvGlobal = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};

export interface SetupDomOptions {
  url?: string;
}

/**
 * Registers a scoped happy-dom environment for a single test file and tears it
 * down in `afterAll` so globals (`window`, `document`, `fetch`) never leak into
 * non-DOM unit tests running in the same `bun test` process.
 *
 * Prefer queries returned from `render(...)` or `within(document.body)` over the
 * top-level `screen` export, which binds to `document.body` at import time.
 */
export function setupDom(options: SetupDomOptions = {}): void {
  let registeredHere = false;
  let previousActEnv: boolean | undefined;

  beforeAll(() => {
    previousActEnv = actEnvGlobal.IS_REACT_ACT_ENVIRONMENT;
    if (!GlobalRegistrator.isRegistered) {
      GlobalRegistrator.register({ url: options.url ?? "http://localhost:5173" });
      registeredHere = true;
    }
    actEnvGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    cleanup();
    if (previousActEnv === undefined) {
      delete actEnvGlobal.IS_REACT_ACT_ENVIRONMENT;
    } else {
      actEnvGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnv;
    }
    if (registeredHere) {
      await GlobalRegistrator.unregister();
      registeredHere = false;
    }
  });
}

/**
 * Creates a `userEvent` session bound to the active test document.
 * Call inside a test body (after `setupDom()` has registered the DOM).
 */
export function createUser() {
  return userEvent.setup({ document: globalThis.document });
}
