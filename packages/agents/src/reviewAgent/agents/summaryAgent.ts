import { z } from "zod";
import type { ReviewGraphState } from "../state";
import { requestStructuredReview } from "../modelGateway";

const SummarySchema = z.object({
  summary: z.string().max(4_000),
});

export async function summaryAgent(
  state: ReviewGraphState,
): Promise<{ summary: string }> {
  const result = await requestStructuredReview({
    task: "summary",
    reviewRunId: state.reviewRunId,
    agentName: "summary",
    schema: SummarySchema,
    systemPrompt: `
Write a short pull-request review summary.
Describe the change, the risk level, and areas needing human attention.
Do not invent findings. Use only the supplied validated findings.
`,
    reviewData: {
      repository: state.repositoryName,
      pullNumber: state.pullNumber,
      plan: state.plan,
      findings: state.findings,
      //diff. file list
    },
  });

  return { summary: result.summary };
}



// import type { ReviewState } from "./state";
// import { ChatOpenAI } from "@langchain/openai";

// const model = new ChatOpenAI({
//   model: "gpt-4.1-mini",
//   temperature: 0.2,
// });

// export async function summaryAgent(state: typeof ReviewState.State) {
//   const response = await model.invoke([
//     {
//       role: "system",
//       content:
//         "You are a senior code reviewer. Summarize the PR clearly and briefly.",
//     },
//     {
//       role: "user",
//       content: `
// Repository: ${state.repoName}
// PR: #${state.pullNumber}

// Diff:
// ${state.diff}

// Return:
// 1. What changed
// 2. Risk level
// 3. Areas reviewers should inspect
// `,
//     },
//   ]);

//   return {
//     summary: String(response.content),
//   };
// }