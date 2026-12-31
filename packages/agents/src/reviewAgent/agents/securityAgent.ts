// packages/agents/src/agents/securityAgent.ts
import { ChatOpenAI } from "@langchain/openai";
import {ReviewGraphState, ReviewFinding} from "../state"
import { string, z } from "zod";
import {ScanResult} from "../utils"
import { requestStructuredReview } from "../modelGateway";

const SecurityFindingSchema = z.object({
  findings: z.array(
    z.object({
      filePath: z.string(),
      line: z.number(),
      severity: z.enum(["critical", "high", "medium", "low"]),
      category: z.literal("security"),
      title: z.string(),
      body: z.string(),
      hunkId: z.string().min(1),
      evidenceQuote: z.string().min(1), 
      contextItemIds: z.array(z.string()),
      confidence: z.number().min(0).max(1),
    })
  ),
});

// const model = new ChatOpenAI({
//   model: "gpt-4.1",
//   temperature: 0,
// }).withStructuredOutput(SecurityFindingSchema);

export async function securityAgent(state: ReviewGraphState): Promise<{ rawFindings: ReviewFinding[] }> {
// export async function securityAgent(state: any) {
if(!state.plan.specialists.includes("security")){
    return {rawFindings: []}
  }

    const path = new Set(state.plan.contextPaths.security ?? []);
    //@ts-ignore
  const context = state.contextItems.filter((item)=> path.has(item.path))

  const result = await requestStructuredReview({
  task: "specialist",
  reviewRunId: state.reviewRunId,
  agentName: "security",
  schema: SecurityFindingSchema,
  systemPrompt: `
You are a security code reviewer.

Look for authorization bypasses, injection, SSRF, XSS, unsafe deserialization,
secret exposure, insecure cryptography, authentication flaws, and permission bugs.

Report only security findings on changed lines.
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
// You are a security reviewer.
// Look for auth bypasses, injection, unsafe deserialization, secret leaks,
// SSRF, XSS, SQL injection, insecure crypto, and permission bugs.
// Only return findings with concrete evidence from the diff.
// `,
//     },
//     {
//       role: "user",
//       content: JSON.stringify(state.changedFiles, null, 2),
//     },
//   ]);

  // return {
  //   findings: result.findings,
  // };
   return {
    //@ts-ignore
    rawFindings: result.findings,
  };
}