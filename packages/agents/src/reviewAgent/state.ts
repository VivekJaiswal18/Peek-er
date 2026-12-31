import { Annotation } from "@langchain/langgraph";
import { ScannerError, ScannerFinding, ScanResult } from "./utils";

export type ChangedFile = {
  path: string;
  patch: string | null;
  status: string;
};

export type DiffHunk = {
  id: string;
  path: string;
  changedNewLines: number[];
  patch: string;
};

export type CodeContextItem = {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  kind: "changed_hunk" | "enclosing_symbol" | "file_imports";
  content: string;
};

export type SpecialistName = "bug" | "security";

export type ReviewPlan = {
  specialists: SpecialistName[];
  reasons: Partial<Record<SpecialistName, string>>;
  contextPaths: Partial<Record<SpecialistName, string[]>>;
};

export type ReviewFinding = {
  filePath: string;
  line: number;
  severity: "critical" | "high" | "medium" | "low";
  category: "bug" | "security";
  title: string;
  body: string;
  confidence: number;
  hunkId: string;
  evidenceQuote: string;
  contextItemIds: string[];
};

// type ReviewStateDefinition = {
//   // jobId: LastValue<string>;
//   reviewRunId: LastValue<string>;
//   repoName: LastValue<string>;
//   pullNumber: LastValue<number>;
//   diff: LastValue<string>;
//   changedFiles: LastValue<ChangedFile[]>;
//   summary: BaseChannel<string, string | OverwriteValue<string>>;
//   findings: BaseChannel<
//     ReviewFinding[],
//     ReviewFinding[] | OverwriteValue<ReviewFinding[]>
//   >;
// };

export const ReviewState:any = Annotation.Root({
  reviewRunId: Annotation<number>(),
  repositoryName: Annotation<string>(),
  pullNumber: Annotation<number>(),
  headSha: Annotation<string>(),

  changedFiles: Annotation<ChangedFile[]>(),
  hunks: Annotation<DiffHunk[]>(),
  contextItems: Annotation<CodeContextItem[]>(),
  changedLinesByPath: Annotation<Record<string, number[]>>(),

  plan: Annotation<ReviewPlan>({
      reducer: (_current: ReviewPlan, update: ReviewPlan) => update,/*check why */
    default: () => ({
      specialists: [],
      reasons: {},
      contextPaths: {},
    }),
  }),

  // Parallel specialist agents append only here.
  rawFindings: Annotation<ReviewFinding[]>({
  reducer: (current: ReviewFinding[], update: ReviewFinding[]) => current.concat(update),
    // reducer: (current, update) => current.concat(update),/*check why */
    default: () => [],
  }),

  // Only the validator writes this field.
  findings: Annotation<ReviewFinding[]>({
      reducer: (_current: ReviewFinding[], update: ReviewFinding[]) => update, /*check why */
    default: () => [],
  }),
  workspaceRoot: Annotation<string>(),
  scannerFindings: Annotation<ScannerFinding[]>({
    reducer: (_current, update)=> update,
    default: () => [],
  }),
  scannerErrors: Annotation<ScannerError[]>({
    reducer: (_current, update)=> update,
    default: () => [],
  }),
  summary: Annotation<string>({
      reducer: (_current: string, update: string) => update, /*check why */
    default: () => "",
  }),
});

export type ReviewGraphState = typeof ReviewState.State;






// import {
//   Annotation,
//   type AnnotationRoot,
//   type BaseChannel,
//   type LastValue,
//   type OverwriteValue,
// } from "@langchain/langgraph";

// export type ChangedFile = {
//   path: string;
//   patch: string;
// };

// export type ReviewFinding = {
//   filePath: string;
//   line: number;
//   severity: "critical" | "high" | "medium" | "low";
//   category: "bug" | "security" | "performance" | "test" | "maintainability";
//   title: string;
//   body: string;
//   confidence: number;
  
//   hunkId: string;
//   evidenceQuote: string;
//   contextItemIds: string[];
// };

// export type ReviewAgentState = {
//   jobId: string;
//   repoName: string;
//   pullNumber: number;
//   diff: string;
//   changedFiles: ChangedFile[];
//   summary: string;
//   findings: ReviewFinding[];
// };

// type ReviewStateDefinition = {
//   // jobId: LastValue<string>;
//   reviewRunId: LastValue<string>;
//   repoName: LastValue<string>;
//   pullNumber: LastValue<number>;
//   diff: LastValue<string>;
//   changedFiles: LastValue<ChangedFile[]>;
//   summary: BaseChannel<string, string | OverwriteValue<string>>;
//   findings: BaseChannel<
//     ReviewFinding[],
//     ReviewFinding[] | OverwriteValue<ReviewFinding[]>
//   >;
// };

// export const ReviewState: AnnotationRoot<ReviewStateDefinition> =
//   Annotation.Root({
//   // jobId: Annotation<string>(),
//   reviewRunId: Annotation<string>(),
//   repoName: Annotation<string>(),
//   pullNumber: Annotation<number>(),
//   diff: Annotation<string>(),
//   changedFiles: Annotation<ChangedFile[]>(),
//   // changedFiles: Annotation<Array<{ path: string; patch:  string }>>(),
//   summary: Annotation<string>({
//     reducer: (_current: string, update: string) => update,
//     default: () => "",
//   }),
//   findings: Annotation<ReviewFinding[]>({
//     reducer: (current: ReviewFinding[], update: ReviewFinding[]) => current.concat(update),
//     default: () => [],
//   }),
// });

// export type ReviewGraphState = typeof ReviewState.State