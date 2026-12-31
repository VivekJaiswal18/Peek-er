import { execFile } from "node:child_process";
import {
  basename,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { realpathSync, statSync } from "node:fs";
import type { ChangedFile } from "./state";
import { createHash } from "node:crypto";


export type ScannerFinding = {
  scanner: ScanResult["scanner"];
  ruleId: string;
  filePath: string;
  line?: number;
  severity: "critical" | "high" | "medium" | "low" | "info" | "unknown";
  message: string;
  fingerprint: string;
};

export type ScannerError = {
  scanner: ScanResult["scanner"];
  message: string;
};

type NormalizedScannerResults = {
  findings: ScannerFinding[];
  errors: ScannerError[];
};

type JsonObject = Record<string, unknown>;


export type ScannerName =
  | "gitleaks"
  | "semgrep"
  | "hadolint"
  | "shellcheck"
  | "actionlint"
  | "osv-scanner";

export type ScanResult = {
  scanner: ScannerName;
  paths: string[];
  exitCode: number;
  stdout: string;
  stderr: string;
};

function changedPaths(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
  matches: (path: string) => boolean = () => true,
): string[] {
  const root = realpathSync(workspaceRoot);
  const paths = new Set<string>();

  for (const file of changedFiles) {
    if (file.status === "removed" || !matches(file.path)) continue;

    try {
      const absolute = realpathSync(resolve(root, file.path));
      const pathFromRoot = relative(root, absolute);

      if (
        pathFromRoot === "" ||
        pathFromRoot === ".." ||
        pathFromRoot.startsWith(`..${sep}`) ||
        isAbsolute(pathFromRoot)
      ) {
        continue;
      }

      if (statSync(absolute).isFile()) paths.add(pathFromRoot);
    } catch {
      // Deleted or unavailable files aren't scannable from this checkout.
    }
  }

  return [...paths];
}

function runScanner(
  scanner: ScannerName,
  args: string[],
  workspaceRoot: string,
  paths: string[],
): Promise<ScanResult> {
  return new Promise((resolveResult, reject) => {
    execFile(
      scanner,
      args,
      {
        cwd: workspaceRoot,
        encoding: "utf8",
        timeout: 120_000,
        maxBuffer: 20 * 1024 * 1024,
        shell: false,
      },
      (error, stdout, stderr) => {
        const code = error?.code;

        // A normal nonzero scanner exit can mean “findings found.”
        // Preserve its output so the caller can parse the report.
        if (code === "ENOENT" || error?.killed) {
          reject(error);
          return;
        }

        resolveResult({
          scanner,
          paths,
          exitCode: typeof code === "number" ? code : error ? 1 : 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

function dockerfile(path: string): boolean {
  return /^Dockerfile(?:\..*)?$/i.test(basename(path));
}

function shellScript(path: string): boolean {
  return /\.(sh|bash|bats)$/i.test(path);
}

function actionWorkflow(path: string): boolean {
  return /^\.github\/workflows\/.+\.ya?ml$/i.test(path);
}

function dependencyFile(path: string): boolean {
  return /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|go\.mod|poetry\.lock|Pipfile\.lock|uv\.lock|composer\.lock|Gemfile\.lock|pom\.xml|gradle\.lockfile)$/i.test(
    path,
  );
}

export async function scanGitleaks(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot);
  const results: ScanResult[] = [];

  // Run per file so Gitleaks is limited to the changed paths.
  for (const path of paths) {
    results.push(
      await runScanner(
        "gitleaks",
        ["dir", "--report-format", "json", "--redact", "--exit-code", "0", path],
        workspaceRoot,
        [path],
      ),
    );
  }

  return results;
}

export async function scanSemgrep(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot);
  if (paths.length === 0) return [];

  return [
    await runScanner(
      "semgrep",
      ["scan", "--config", "auto", "--json", ...paths],
      workspaceRoot,
      paths,
    ),
  ];
}

export async function scanHadolint(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot, dockerfile);
  if (paths.length === 0) return [];

  return [
    await runScanner(
      "hadolint",
      ["--format", "json", ...paths],
      workspaceRoot,
      paths,
    ),
  ];
}

export async function scanShellcheck(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot, shellScript);
  if (paths.length === 0) return [];

  return [
    await runScanner(
      "shellcheck",
      ["--format=json", ...paths],
      workspaceRoot,
      paths,
    ),
  ];
}

export async function scanActionlint(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot, actionWorkflow);
  if (paths.length === 0) return [];

  return [
    await runScanner(
      "actionlint",
      ["-format", "{{json .}}", ...paths],
      workspaceRoot,
      paths,
    ),
  ];
}

export async function scanOsv(
  changedFiles: ChangedFile[],
  workspaceRoot: string,
): Promise<ScanResult[]> {
  const paths = changedPaths(changedFiles, workspaceRoot, dependencyFile);
  if (paths.length === 0) return [];

  return [
    await runScanner(
      "osv-scanner",
      [
        "scan",
        "source",
        "--format",
        "json",
        ...paths.map((path) => `--lockfile=${path}`),
      ],
      workspaceRoot,
      paths,
    ),
  ];
}

function object(value: unknown): JsonObject | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as JsonObject;
  }
  return undefined;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function cleanPath(value: unknown, fallback: string): string {
  return text(value, fallback).replaceAll("\\", "/").replace(/^\.\//, "");
}

function severity(value: unknown): ScannerFinding["severity"] {
  switch (text(value).toLowerCase()) {
    case "critical":
      return "critical";
    case "high":
    case "error":
      return "high";
    case "medium":
    case "warning":
      return "medium";
    case "low":
      return "low";
    case "info":
    case "style":
      return "info";
    default:
      return "unknown";
  }
}

function makeFinding(
  result: ScanResult,
  input: {
    ruleId?: string;
    filePath?: unknown;
    line?: number;
    severity?: unknown;
    message?: unknown;
    fingerprint?: unknown;
  },
): ScannerFinding {
  const filePath = cleanPath(input.filePath, result.paths[0] ?? "unknown");
  const ruleId = text(input.ruleId, result.scanner);
  const message = text(input.message, `${result.scanner} reported a finding`);

  const stableFingerprint =
    text(input.fingerprint) ||
    createHash("sha256")
      .update(
        [
          result.scanner,
          ruleId,
          filePath,
          number(input.line) ?? "",
          message,
        ].join("\0"),
      )
      .digest("hex");

  return {
    scanner: result.scanner,
    ruleId,
    filePath,
    line: Number(input.line),
    severity: severity(input.severity),
    message: message.slice(0, 2_000),
    fingerprint: stableFingerprint,
  };
}

function parseReport(result: ScanResult): unknown {
  if (!result.stdout.trim()) return [];

  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(
      `${result.scanner} returned non-JSON output (exit ${result.exitCode})`,
    );
  }
}

function normalizeOne(result: ScanResult): ScannerFinding[] {
  const raw = parseReport(result);

  if (result.scanner === "gitleaks") {
    // Deliberately do not copy Match or Secret into our finding.
    return array(raw).map((value) => {
      const item = object(value) ?? {};
      return makeFinding(result, {
        ruleId: text(item.RuleID, text(item.rule)),
        filePath: item.File,
        line: Number(item.StartLine),
        severity: "high", // Product policy: treat a detected secret as high.
        message: item.Description,
        fingerprint: item.Fingerprint,
      });
    });
  }

  if (result.scanner === "semgrep") {
    const report = object(raw) ?? {};
    return array(report.results).map((value) => {
      const item = object(value) ?? {};
      const start = object(item.start) ?? {};
      const extra = object(item.extra) ?? {};

      return makeFinding(result, {
        ruleId: String(item.check_id),
        filePath: item.path,
        line: Number(start.line),
        severity: extra.severity,
        message: extra.message,
        fingerprint: extra.fingerprint,
      });
    });
  }

  if (result.scanner === "hadolint") {
    return array(raw).map((value) => {
      const item = object(value) ?? {};
      const code = object(item.code) ?? {};

      return makeFinding(result, {
        ruleId: String(code.code),
        filePath: item.file,
        line: Number(item.line),
        severity: item.level,
        message: item.message,
      });
    });
  }

  if (result.scanner === "shellcheck") {
    return array(raw).map((value) => {
      const item = object(value) ?? {};

      return makeFinding(result, {
        ruleId: `SC${String(item.code ?? "")}`,
        filePath: item.file,
        line: Number(item.line),
        severity: item.level,
        message: item.message,
      });
    });
  }

  if (result.scanner === "actionlint") {
    return array(raw).map((value) => {
      const item = object(value) ?? {};

      return makeFinding(result, {
        ruleId: text(item.Kind, "actionlint"),
        filePath: item.Filepath ?? item.filepath,
        line: Number(item.Line ?? item.line),
        severity: "error",
        message: item.Message ?? item.message,
      });
    });
  }

  // OSV-Scanner groups vulnerabilities under result → packages.
  const report = object(raw) ?? {};
  const findings: ScannerFinding[] = [];

  for (const resultGroup of array(report.results)) {
    const group = object(resultGroup) ?? {};
    const source = object(group.source) ?? {};
    const sourcePath = source.path;

    for (const packageEntry of array(group.packages)) {
      const packageInfo = object(packageEntry) ?? {};
      const pkg = object(packageInfo.package) ?? {};

      for (const vulnerability of array(packageInfo.vulnerabilities)) {
        const vuln = object(vulnerability) ?? {};
        const aliases = array(vuln.aliases).filter(
          (alias): alias is string => typeof alias === "string",
        );

        findings.push(
          makeFinding(result, {
            ruleId: text(vuln.id, aliases[0] ?? "OSV"),
            filePath: sourcePath,
            severity: "unknown",
            message: [
              text(vuln.summary, text(vuln.details, "Vulnerable dependency")),
              `Package: ${text(pkg.name, "unknown")}@${text(pkg.version, "unknown")}`,
            ].join(" — "),
          }),
        );
      }
    }
  }

  return findings;
}

export function normalizeScannerResults(
  results: ScanResult[],
): NormalizedScannerResults {
  const findings: ScannerFinding[] = [];
  const errors: ScannerError[] = [];

  for (const result of results) {
    try {
      findings.push(...normalizeOne(result));
    } catch (error) {
      errors.push({
        scanner: result.scanner,
        message:
          error instanceof Error ? error.message : "Could not parse scanner output",
      });
    }
  }

  // Different scanners can report the same location/rule. Deduplicate exact matches.
  const uniqueFindings = [
    ...new Map(findings.map((finding) => [finding.fingerprint, finding])).values(),
  ];

  return { findings: uniqueFindings, errors };
}