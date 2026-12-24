import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface RawWorkspace {
  name: string;
  relDir: string;
  absDir: string;
  allDeps: string[];
  exportsField: unknown;
}

interface WorkspaceInfo {
  name: string;
  relDir: string;
  absDir: string;
  kind: "app" | "package";
  internalDeps: Set<string>;
  exportsKeys: Set<string> | null;
}

interface ScanContext {
  rootDir: string;
  scopePrefix: string;
  workspaces: WorkspaceInfo[];
  workspacesByName: Map<string, WorkspaceInfo>;
}

const COMMENT_STRIP_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const IMPORT_SPECIFIER_RE =
  /(?:\b(?:import|export)\s+(?:type\s+)?(?:[^"'`]*?\s+from\s+)?|\bimport\s*\()\s*["']([^"']+)["']/g;
const PROCESS_ENV_RE = /\bprocess\.env\b/;
const FORBIDDEN_INFRA_PACKAGES = new Set(["pg", "pg-pool", "amqplib"]);
const CANONICAL_ENV_REL_PATH = "packages/platform/src/config/env.ts";
const IGNORED_DIRS = new Set(["node_modules", "dist", ".git"]);

function expandSinglePattern(rootDir: string, pattern: string): string[] {
  const clean = pattern.replace(/\/+$/, "");
  if (!clean.endsWith("/*")) {
    const candidate = path.join(rootDir, clean);
    return fs.existsSync(path.join(candidate, "package.json")) ? [candidate] : [];
  }

  const parentAbs = path.join(rootDir, clean.slice(0, -2));
  if (!fs.existsSync(parentAbs)) {
    return [];
  }

  const matches: string[] = [];
  for (const entry of fs.readdirSync(parentAbs, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(parentAbs, entry.name);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      matches.push(candidate);
    }
  }
  return matches;
}

function expandWorkspacePatterns(rootDir: string, patterns: string[]): string[] {
  const dirs: string[] = [];
  for (const pattern of patterns) {
    dirs.push(...expandSinglePattern(rootDir, pattern));
  }
  return dirs.sort();
}

function collectSourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function isTestFile(relPath: string): boolean {
  return (
    relPath.endsWith(".test.ts") ||
    relPath.endsWith(".test.tsx") ||
    relPath.endsWith(".spec.ts") ||
    relPath.includes("/__tests__/") ||
    relPath.includes("/tests/")
  );
}

function extractImportSpecifiers(cleanSource: string): string[] {
  const specs: string[] = [];
  for (const match of cleanSource.matchAll(IMPORT_SPECIFIER_RE)) {
    if (match[1]) specs.push(match[1]);
  }
  return specs;
}

function parseExportsKeys(exportsField: unknown): Set<string> | null {
  if (typeof exportsField === "string") {
    return new Set(["."]);
  }
  if (typeof exportsField === "object" && exportsField !== null) {
    return new Set(Object.keys(exportsField as Record<string, unknown>));
  }
  return null;
}

function readRawWorkspace(rootDir: string, absDir: string): RawWorkspace {
  const relDir = path.relative(rootDir, absDir).split(path.sep).join("/");
  const pkgJson = JSON.parse(fs.readFileSync(path.join(absDir, "package.json"), "utf-8")) as {
    name?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    exports?: unknown;
  };

  return {
    name: pkgJson.name ?? relDir,
    relDir,
    absDir,
    allDeps: [
      ...Object.keys(pkgJson.dependencies ?? {}),
      ...Object.keys(pkgJson.devDependencies ?? {}),
      ...Object.keys(pkgJson.peerDependencies ?? {}),
    ],
    exportsField: pkgJson.exports,
  };
}

function detectScopePrefix(rawWorkspaces: RawWorkspace[]): string {
  for (const ws of rawWorkspaces) {
    if (ws.name.startsWith("@") && ws.name.includes("/")) {
      const scope = ws.name.split("/")[0];
      if (scope) return `${scope}/`;
    }
  }
  return "@internal/";
}

function loadScanContext(rootDir: string): ScanContext | null {
  const rootPkgPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(rootPkgPath)) return null;

  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf-8")) as {
    workspaces?: string[] | { packages?: string[] };
  };
  const patterns = Array.isArray(rootPkg.workspaces)
    ? rootPkg.workspaces
    : (rootPkg.workspaces?.packages ?? []);

  const rawWorkspaces = expandWorkspacePatterns(rootDir, patterns).map((dir) =>
    readRawWorkspace(rootDir, dir),
  );
  const scopePrefix = detectScopePrefix(rawWorkspaces);
  const workspacesByName = new Map<string, WorkspaceInfo>();
  const workspaces: WorkspaceInfo[] = [];

  for (const raw of rawWorkspaces) {
    const info: WorkspaceInfo = {
      name: raw.name,
      relDir: raw.relDir,
      absDir: raw.absDir,
      kind: raw.relDir.startsWith("packages/") ? "package" : "app",
      internalDeps: new Set(raw.allDeps.filter((dep) => dep.startsWith(scopePrefix))),
      exportsKeys: parseExportsKeys(raw.exportsField),
    };
    workspaces.push(info);
    workspacesByName.set(info.name, info);
  }

  return { rootDir, scopePrefix, workspaces, workspacesByName };
}

function checkSingleWorkspaceDag(ctx: ScanContext, ws: WorkspaceInfo): string[] {
  const contractsPkgName = `${ctx.scopePrefix}contracts`;
  if (ws.relDir === "packages/contracts" || ws.relDir === "packages/emails") {
    return ws.internalDeps.size > 0
      ? [
          `[${ws.relDir}/package.json] Leaf package "${ws.name}" must have zero internal ${ctx.scopePrefix}* dependencies (found: ${[...ws.internalDeps].join(", ")})`,
        ]
      : [];
  }

  if (ws.relDir === "packages/platform") {
    return [...ws.internalDeps]
      .filter((dep) => dep !== contractsPkgName)
      .map(
        (dep) =>
          `[${ws.relDir}/package.json] "${ws.name}" may only depend on "${contractsPkgName}" internally (found: "${dep}")`,
      );
  }

  return [...ws.internalDeps]
    .filter((dep) => ws.kind === "app" && ctx.workspacesByName.get(dep)?.kind === "app")
    .map(
      (dep) =>
        `[${ws.relDir}/package.json] App "${ws.name}" must not depend on app workspace "${dep}"`,
    );
}

function checkWorkspaceDag(ctx: ScanContext): string[] {
  return ctx.workspaces.flatMap((ws) => checkSingleWorkspaceDag(ctx, ws));
}

function checkScopedImport(
  ctx: ScanContext,
  ws: WorkspaceInfo,
  fileRel: string,
  spec: string,
): string | null {
  const remainder = spec.slice(ctx.scopePrefix.length);
  const slashIdx = remainder.indexOf("/");
  const pkgShort = slashIdx === -1 ? remainder : remainder.slice(0, slashIdx);
  const subpath = slashIdx === -1 ? "." : `./${remainder.slice(slashIdx + 1)}`;
  const targetWs = ctx.workspacesByName.get(`${ctx.scopePrefix}${pkgShort}`);

  if (!targetWs) {
    return `[${fileRel}] Imports unknown internal workspace "${spec}"`;
  }
  if (targetWs.name === ws.name) {
    return null;
  }
  if (targetWs.kind === "app") {
    return `[${fileRel}] Cross-app import "${spec}" is forbidden; apps/* must never import from each other`;
  }
  if (targetWs.exportsKeys && !targetWs.exportsKeys.has(subpath)) {
    return `[${fileRel}] Import "${spec}" bypasses declared package.json exports of "${targetWs.name}" (allowed: ${[...targetWs.exportsKeys].join(", ")})`;
  }
  return null;
}

function checkRelativeEscape(
  ctx: ScanContext,
  ws: WorkspaceInfo,
  fileAbs: string,
  fileRel: string,
  spec: string,
): string | null {
  const resolved = path.resolve(path.dirname(fileAbs), spec);
  const relToWs = path.relative(ws.absDir, resolved);
  if (!relToWs.startsWith("..") && !path.isAbsolute(relToWs)) {
    return null;
  }
  const targetOtherWs = ctx.workspaces.find(
    (other) =>
      other.absDir !== ws.absDir &&
      (resolved === other.absDir || resolved.startsWith(`${other.absDir}${path.sep}`)),
  );
  return targetOtherWs
    ? `[${fileRel}] Relative import "${spec}" crosses workspace boundary into "${targetOtherWs.relDir}"`
    : null;
}

function checkDirectInfraImport(
  ctx: ScanContext,
  fileRel: string,
  testFile: boolean,
  spec: string,
): string | null {
  if (testFile) return null;
  const inFeatureOrConsumer =
    fileRel.startsWith("apps/api/src/features/") ||
    fileRel.startsWith("apps/worker/src/consumers/");
  if (!inFeatureOrConsumer) return null;

  const basePkg = spec.startsWith("@")
    ? spec.split("/").slice(0, 2).join("/")
    : (spec.split("/")[0] ?? spec);

  return FORBIDDEN_INFRA_PACKAGES.has(basePkg)
    ? `[${fileRel}] Direct infrastructure driver import "${spec}" is forbidden in feature/consumer logic; inject ${ctx.scopePrefix}platform abstractions instead`
    : null;
}

function checkSingleImport(
  ctx: ScanContext,
  ws: WorkspaceInfo,
  fileAbs: string,
  fileRel: string,
  testFile: boolean,
  spec: string,
): string[] {
  const errors: string[] = [];
  if (spec.startsWith(ctx.scopePrefix)) {
    const err = checkScopedImport(ctx, ws, fileRel, spec);
    if (err) errors.push(err);
  } else if (spec.startsWith(".")) {
    const err = checkRelativeEscape(ctx, ws, fileAbs, fileRel, spec);
    if (err) errors.push(err);
  }
  const infraErr = checkDirectInfraImport(ctx, fileRel, testFile, spec);
  if (infraErr) errors.push(infraErr);
  return errors;
}

function checkSourceFile(ctx: ScanContext, ws: WorkspaceInfo, fileAbs: string): string[] {
  const fileRel = path.relative(ctx.rootDir, fileAbs).split(path.sep).join("/");
  const cleanContent = fs.readFileSync(fileAbs, "utf-8").replace(COMMENT_STRIP_RE, "");
  const testFile = isTestFile(fileRel);
  const errors = extractImportSpecifiers(cleanContent).flatMap((spec) =>
    checkSingleImport(ctx, ws, fileAbs, fileRel, testFile, spec),
  );

  const isRuntimeSrc = !testFile && fileRel !== CANONICAL_ENV_REL_PATH && fileRel.includes("/src/");
  if (isRuntimeSrc && PROCESS_ENV_RE.test(cleanContent)) {
    errors.push(
      `[${fileRel}] Direct process.env access is forbidden outside "${CANONICAL_ENV_REL_PATH}"`,
    );
  }
  return errors;
}

export function analyzeRepositoryArchitecture(rootDir: string): string[] {
  const ctx = loadScanContext(rootDir);
  if (!ctx) {
    return [`Missing root package.json at ${rootDir}`];
  }

  const errors = checkWorkspaceDag(ctx);
  for (const ws of ctx.workspaces) {
    for (const fileAbs of collectSourceFiles(ws.absDir)) {
      errors.push(...checkSourceFile(ctx, ws, fileAbs));
    }
  }
  return errors;
}

if (import.meta.main) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const violations = analyzeRepositoryArchitecture(rootDir);

  if (violations.length > 0) {
    process.stderr.write(`Architecture check failed (${violations.length} violation(s)):\n`);
    for (const violation of violations) {
      process.stderr.write(`  - ${violation}\n`);
    }
    process.exit(1);
  }

  process.stdout.write(
    "Architecture check passed (workspace DAG, exports, env, and adapter boundaries verified).\n",
  );
}
