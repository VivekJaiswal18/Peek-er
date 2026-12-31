import { END, START, StateGraph } from "@langchain/langgraph";
import { bugAgent } from "./agents/bugAgent";
import { planReview } from "./orchestration";
import { securityAgent } from "./agents/securityAgent";
import { ReviewGraphState, ReviewState } from "./state";
import { summaryAgent } from "./agents/summaryAgent";
import { validateFindings } from "./validateFindings";
import { langsmithClient } from "../tests/langSmith-client";
import {traceable, TraceableFunction} from "langsmith/traceable"
import { addSyntheticLeadingComment } from "typescript";
import {scannerNode} from "./nodes/scannerNode"

export const graph: any = new StateGraph(ReviewState)
  .addNode("plan_review", planReview)
  .addNode("bug_review", bugAgent)
  .addNode("security_review", securityAgent)
  .addNode("scannerNode", scannerNode)
  .addNode("validate_findings", validateFindings)
  .addNode("write_summary", summaryAgent)

  .addEdge(START, "scannerNode")
  .addEdge("scannerNode", "plan_review")

  // These run in parallel. An unselected specialist returns immediately
  // without making a model request.
  .addEdge("plan_review", "bug_review")
  .addEdge("plan_review", "security_review")

  // .addEdge("bug_review", "validate_findings")
  // .addEdge("security_review", "validate_findings")

  .addEdge(["bug_review", "security_review"], "validate_findings") //only for all fan-out, for conditionalEdge use the above commented one

  .addEdge("validate_findings", "write_summary")
  .addEdge("write_summary", END)
  .compile();

  export const reviewGraph: any = traceable(async (state: ReviewGraphState) =>{
  const result = await graph.invoke(state);
  return result;
},
{
  name: 'code-review-pipeline',
  client: langsmithClient,
  metadata: {version: '1.0'}
})



// import { StateGraph, START, END } from "@langchain/langgraph";
// import { ReviewState } from "./state";
// import { summaryAgent } from "./summaryAgent";
// import { bugAgent } from "./bugAgent";
// import { securityAgent } from "./securityAgent";
// import { dedupeAgent } from "./dedupe";

// export const reviewGraph: any = new StateGraph(ReviewState)
//   .addNode("summary", summaryAgent)
//   .addNode("bug_review", bugAgent)
//   .addNode("security_review", securityAgent)
//   .addNode("dedupe", dedupeAgent)

//   .addEdge(START, "summary")
//   .addEdge(START, "bug_review")
//   .addEdge(START, "security_review")

//   .addEdge("summary", "dedupe")
//   .addEdge("bug_review", "dedupe")
//   .addEdge("security_review", "dedupe")

//   .addEdge("dedupe", END)
//   .compile();



//   function routeAgents(state: ReviewState): string[] {
//   return state.plan.agents;
// }





// import { reviewGraph } from "@peek/agents/reviewGraph";

// export async function processReviewJob(job: ReviewJob) {
//   const result = await reviewGraph.invoke({
//     jobId: job.id,
//     repoName: job.repoName,
//     pullNumber: job.pullNumber,
//     diff: job.diff,
//     changedFiles: job.changedFiles,
//   });

//   await saveReviewResult(job.id, result.summary, result.findings);
//   await publishGithubReview(job, result.summary, result.findings);
// }


// 3 options
// import { reviewGraph } from "@peek/agents/reviewGraph";

// export async function processReviewJob(job: ReviewJob) {
//   const result = await reviewGraph.invoke({
//     jobId: job.id,
//     repoName: job.repoName,
//     pullNumber: job.pullNumber,
//     diff: job.diff,
//     changedFiles: job.changedFiles,
//   });

//   await saveReviewResult(job.id, result.summary, result.findings);
//   await publishGithubReview(job, result.summary, result.findings);
// }

// const model = new ChatOpenAI({
//   model: "gpt-4.1",
//   temperature: 0,
// }).withStructuredOutput(FindingSchema);

// const result = await model.invoke([
//   { role: "system", content: "You are a bug reviewer..." },
//   { role: "user", content: JSON.stringify(state.changedFiles) },
// ]);
// async function bugAgent(state) {
//   const result = await callOpenAIForBugReview(state.changedFiles);

//   return {
//     findings: result.findings,
//   };
// }
