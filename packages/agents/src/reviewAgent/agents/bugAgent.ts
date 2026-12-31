import { z } from "zod";
import type {ReviewFinding, ReviewState, ReviewGraphState}  from "../state";
// import { ChatOpenAI } from "@langchain/openai";
import {requestStructuredReview } from "../modelGateway"
import { isTemplateSpan } from "typescript";
import { ScanResult } from "../utils";

const FindingSchema = z.object({
  findings: z.array(
    z.object({
      filePath: z.string(),
      line: z.number(),
      severity: z.enum(["critical", "high", "medium", "low"]),
      category: z.literal("bug"),
      title: z.string(),
      body: z.string(),
      confidence: z.number().min(0).max(1),
      hunkId: z.string().min(1),
      evidenceQuote: z.string().min(1),
      contextItemIds: z.array(z.string()),
    })
  ),
});

// const model = new ChatOpenAI({
//   model: "openai/gpt-oss-120b:free",
//   streamUsage: false,
//   apiKey: process.env.OPENROUTER_API_KEY,
//   temperature: 0,
//   configuration: {
//   baseURL: "https://openrouter.ai/api/v1",
//    defaultHeaders: {
//       "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
//       "X-OpenRouter-Title": process.env.OPENROUTER_APP_NAME || "Peek-er",
//     },
// }}).withStructuredOutput(FindingSchema);

// const result = await requestStructuredReview({
//   task: "specialist",
//   reviewRunId: state.reviewRunId,
//   agentName: "bug",
//   schema: FindingSchema,
//   systemPrompt: `
// You are a bug-finding code reviewer.
// Report only correctness defects on changed lines.
// Every finding must use a supplied hunkId.
// evidenceQuote must be an exact quote from supplied context.
// Use only supplied contextItemIds.
// If evidence is insufficient, return no finding.
// `,
//   reviewData: {
//     repository: state.repositoryName,
//     pullNumber: state.pullNumber,
//     changedLinesByPath: state.changedLinesByPath,
//     context,
//   },
// });

type BugAgentState = {
  repoName: string;
  pullNumber: number;
  diff: string;
  scannerFindings: ScanResult
  changedFiles: Array<{
    path: string;
    patch: string;
  }>;
};

// export async function bugAgent(state: BugAgentState): Promise<{ rawFindings: ReviewFinding[] }> {
export async function bugAgent(state: ReviewGraphState): Promise<{ rawFindings: ReviewFinding[] }> {
  if(!state.plan.specialists.includes("bug")){
    return {rawFindings: []}
  }

  const path = new Set(state.plan.contextPaths.bug ?? []);
  //@ts-ignore
  const context = state.contextItems.filter((item)=> path.has(item.path))
  .slice(0, 150);
  const result = await requestStructuredReview({
  task: "specialist",
  reviewRunId: state.reviewRunId,
  agentName: "bug",
  schema: FindingSchema,
  systemPrompt: `
You are a bug-finding code reviewer.
Report only correctness defects on changed lines.
Every finding must use a supplied hunkId.
evidenceQuote must be an exact quote from supplied context.
Use only supplied contextItemIds.
If evidence is insufficient, return no finding.
`,
  reviewData: {
    repository: state.repositoryName,
    pullNumber: state.pullNumber,
    scannerFindings: state.scannerFindings,
    scannerErrors: state.scannerErrors,
    changedLinesByPath: state.changedLinesByPath,
    context,
  },
});

//   const result = await model.invoke([
//     {
//       role: "system",
//       content: `
// You are a bug-finding code reviewer.
// Only report real correctness issues.
// Do not nitpick style.
// Only comment on lines present in the diff.
// If uncertain, return no finding.
// `,
//     },
//     {
//       role: "user",
//       content: JSON.stringify({
//         repository: state.repositoryName,
//         pullNumber: state.pullNumber,
//         changedLinesByPath: state.changedLinesByPath,
//         context,
//     }),
//     },
// //     {
// //       role: "user",
// //       content: `
// // Repository: ${state.repoName}
// // Pull Request: #${state.pullNumber}

// // Diff:
// // ${state.diff}

// // Changed files:
// // ${JSON.stringify(state.changedFiles, null, 2)}

// // `,
// //     },
//   ]);

  return {
    rawFindings: result.findings,
  };
}