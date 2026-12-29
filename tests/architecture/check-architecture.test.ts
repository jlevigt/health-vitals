import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepositoryArchitecture } from "../../scripts/check-architecture.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tempDirs: string[] = [];

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function writeText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createSyntheticMonorepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arch-check-test-"));
  tempDirs.push(dir);

  writeJson(path.join(dir, "package.json"), {
    name: "fixture-monorepo",
    private: true,
    workspaces: ["apps/*", "packages/*"],
  });

  writeJson(path.join(dir, "packages/contracts/package.json"), {
    name: "@fixture/contracts",
    exports: { ".": "./src/index.ts" },
  });
  writeText(path.join(dir, "packages/contracts/src/index.ts"), "export const VERSION = 1;\n");

  writeJson(path.join(dir, "packages/platform/package.json"), {
    name: "@fixture/platform",
    exports: {
      ".": "./src/index.ts",
      "./config/env": "./src/config/env.ts",
    },
    dependencies: {
      "@fixture/contracts": "workspace:*",
    },
  });
  writeText(
    path.join(dir, "packages/platform/src/config/env.ts"),
    "export const NODE_ENV = process.env.NODE_ENV ?? 'development';\n",
  );
  writeText(
    path.join(dir, "packages/platform/src/index.ts"),
    "export { VERSION } from '@fixture/contracts';\n",
  );

  writeJson(path.join(dir, "apps/api/package.json"), {
    name: "@fixture/api",
    dependencies: {
      "@fixture/contracts": "workspace:*",
      "@fixture/platform": "workspace:*",
    },
  });
  writeText(
    path.join(dir, "apps/api/src/features/users/service.ts"),
    "import { VERSION } from '@fixture/contracts';\nexport const v = VERSION;\n",
  );

  writeJson(path.join(dir, "apps/worker/package.json"), {
    name: "@fixture/worker",
    dependencies: {
      "@fixture/contracts": "workspace:*",
      "@fixture/platform": "workspace:*",
    },
  });
  writeText(
    path.join(dir, "apps/worker/src/consumers/job.ts"),
    "import { NODE_ENV } from '@fixture/platform/config/env';\nexport const mode = NODE_ENV;\n",
  );

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Architecture boundary checker", () => {
  it("passes with zero violations on the live repository", () => {
    expect(analyzeRepositoryArchitecture(repoRoot)).toEqual([]);
  });

  it("passes on a valid synthetic monorepo fixture", () => {
    const dir = createSyntheticMonorepo();
    expect(analyzeRepositoryArchitecture(dir)).toEqual([]);
  });

  it("rejects internal workspace dependencies in leaf contracts package and cross-app package.json deps", () => {
    const dir = createSyntheticMonorepo();
    writeJson(path.join(dir, "packages/contracts/package.json"), {
      name: "@fixture/contracts",
      exports: { ".": "./src/index.ts" },
      dependencies: { "@fixture/platform": "workspace:*" },
    });
    writeJson(path.join(dir, "apps/api/package.json"), {
      name: "@fixture/api",
      dependencies: { "@fixture/worker": "workspace:*" },
    });

    const errors = analyzeRepositoryArchitecture(dir);
    expect(errors.some((e) => e.includes('Leaf package "@fixture/contracts"'))).toBe(true);
    expect(errors.some((e) => e.includes('App "@fixture/api" must not depend on app'))).toBe(true);
  });

  it("rejects cross-app imports, relative workspace escapes, and unexported deep package subpaths", () => {
    const dir = createSyntheticMonorepo();
    writeText(
      path.join(dir, "apps/api/src/features/users/bad-imports.ts"),
      [
        "import { mode } from '@fixture/worker';",
        "import { mode as relMode } from '../../../../worker/src/consumers/job.ts';",
        "import { NODE_ENV } from '@fixture/platform/src/config/env.ts';",
        "export const combined = [mode, relMode, NODE_ENV];",
      ].join("\n"),
    );

    const errors = analyzeRepositoryArchitecture(dir);
    expect(errors.some((e) => e.includes('Cross-app import "@fixture/worker"'))).toBe(true);
    expect(errors.some((e) => e.includes("crosses workspace boundary"))).toBe(true);
    expect(errors.some((e) => e.includes("bypasses declared package.json exports"))).toBe(true);
  });

  it("rejects direct process.env reads outside packages/platform/src/config/env.ts while allowing test files", () => {
    const dir = createSyntheticMonorepo();
    writeText(
      path.join(dir, "apps/api/src/features/users/env-leak.ts"),
      "export const secret = process.env.SECRET_JWT_KEY;\n",
    );
    writeText(
      path.join(dir, "apps/api/src/features/users/env-allowed.test.ts"),
      "export const testSecret = process.env.SECRET_JWT_KEY;\n",
    );

    const errors = analyzeRepositoryArchitecture(dir);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("env-leak.ts");
    expect(errors[0]).toContain("Direct process.env access is forbidden");
  });

  it("rejects direct pg and amqplib driver imports inside feature services and worker consumers", () => {
    const dir = createSyntheticMonorepo();
    writeText(
      path.join(dir, "apps/api/src/features/users/direct-pg.ts"),
      "import { Pool } from 'pg';\nexport const p = Pool;\n",
    );
    writeText(
      path.join(dir, "apps/worker/src/consumers/direct-amqp.ts"),
      "import amqp from 'amqplib';\nexport const a = amqp;\n",
    );

    const errors = analyzeRepositoryArchitecture(dir);
    expect(errors).toHaveLength(2);
    expect(errors.some((e) => e.includes("direct-pg.ts"))).toBe(true);
    expect(errors.some((e) => e.includes("direct-amqp.ts"))).toBe(true);
  });
});
