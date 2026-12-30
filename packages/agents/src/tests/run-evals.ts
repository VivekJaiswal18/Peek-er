// // scripts/run-evals.ts
// import { evaluate } from 'langsmith/evaluation';
// import { langsmithClient } from '../langSmith-client';
// import { reviewGraph } from '../reviewGraph';
// import { bugDetectionEvaluator, securityDetectionEvaluator, /*summaryQualityEvaluator,*/ llmJudgeEvaluators } from './evaluators';

// async function runEvaluation() {
//   const results = await evaluate(
//     reviewGraph,
//     {
//       data: 'code-review-golden',
//       evaluators: [
//         bugDetectionEvaluator,
//         securityDetectionEvaluator,
//         // summaryQualityEvaluator,
//         ...llmJudgeEvaluators 
//       ],
//       experimentPrefix: 'code-review-v1',
//       maxConcurrency: 3,
//     },
//     { client: langsmithClient }
//   );
  
//   console.log('Evaluation complete:', results);
  
//   // Print summary
//   for (const [name, scores] of Object.entries(results.results)) {
//     const avg = scores.reduce((a, b) => a + b.score, 0) / scores.length;
//     console.log(`${name}: ${avg.toFixed(3)}`);
//   }
// }

// runEvaluation().catch(console.error);




// 2
// import 'dotenv/config'
// import { evaluate } from 'langsmith/evaluation';
// import { langsmithClient } from '../langSmith-client';
// import { reviewGraph } from '../reviewGraph';
// import {
//   // bugDetectionEvaluator,
//   // securityDetectionEvaluator,
//   // llmJudgeEvaluators,
//   plannerEvaluator,
//   bugFindingEvaluator,
//   securityFindingEvaluator,
//   groundingSafetyEvaluator,
//   promptInjectionEvaluator,
//   summaryCoverageEvaluator,
// } from './evaluators';

// // Wrap the graph so evaluate() gets a plain (input) => output function.
// // Adjust the .invoke(...) / output shape to match reviewGraph's actual API
// // and to match OutputSchema (bugs, securityIssues, summary).

// // async function target(input: Record<string, unknown>) {
// //   const result = await reviewGraph.invoke(input);
// //   return result;
// // }

// async function runEvaluation() {
//   const experimentResults = await evaluate(reviewGraph, {
//     data: 'code-review-golden',
//     // evaluators: [bugDetectionEvaluator, securityDetectionEvaluator, ...llmJudgeEvaluators],
//     evaluators: [plannerEvaluator,
//   bugFindingEvaluator,
//   securityFindingEvaluator,
//   groundingSafetyEvaluator,
//   promptInjectionEvaluator,
//   summaryCoverageEvaluator,],
//     experimentPrefix: 'code-review-v1',
//     maxConcurrency: 2,
//     client: langsmithClient
//   },
//   // {client: langsmithClient},
//   );

//   // ExperimentResults is async-iterable over per-example results, not a
//   // plain { results: {...} } object — aggregate scores manually.
//   const scoresByKey: Record<string, number[]> = {};

//   for await (const row of experimentResults) {
//     for (const evalResult of row.evaluationResults?.results ?? []) {
//       if (typeof evalResult.score !== 'number') continue;
//       const key = evalResult.key ?? 'unknown';
//       (scoresByKey[key] ??= []).push(evalResult.score);
//     }
//   }

//   console.log('Evaluation complete.');
//   for (const [key, scores] of Object.entries(scoresByKey)) {
//     const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
//     console.log(`${key}: ${avg.toFixed(3)} (n=${scores.length})`);
//   }
// }

// runEvaluation().catch(console.error);




import "dotenv/config";
import { evaluate } from "langsmith/evaluation";
import { langsmithClient } from "./langSmith-client";
import { graph } from "../reviewAgent/reviewGraph";
import { deterministicEvaluators } from "./evaluators";

function requireEnvironment(name: string) {
  if (!process.env[name]?.trim()) {
    throw new Error(`${name} must be set before running evaluations`);
  }
}

async function target(inputs: Record<string, unknown>) {
  const result = await graph.invoke(inputs);

  return {
    plan: result.plan,
    findings: result.findings,
    summary: result.summary,
  };
}

async function main() {
  requireEnvironment("LANGSMITH_API_KEY");
  requireEnvironment("LANGSMITH_TRACING_V5");
  requireEnvironment("OPENROUTER_API_KEY");

  if (process.env.LANGSMITH_TRACING_V5 !== "true") {
    throw new Error("LANGSMITH_TRACING_V5 must be exactly true");
  }

  const results = await evaluate(target, {
    client: langsmithClient,
    data: "code-review-golden-v6",
    experimentPrefix: "peeker-review-graph",
    description:
      "End-to-end LangGraph review evaluation with deterministic safety and accuracy metrics.",
    targetConcurrency: 1,
    evaluationConcurrency: 2,
    evaluators: deterministicEvaluators,
    metadata: {
      pipelineVersion: process.env.PEEKER_PIPELINE_VERSION ?? "local",
      specialistModel: process.env.PEEKER_SPECIALIST_MODEL ?? "unknown",
      summaryModel: process.env.PEEKER_SUMMARY_MODEL ?? "unknown",
    },
  });

  const scores: Record<string, number[]> = {};

  for await (const row of results) {
    for (const evaluation of row.evaluationResults.results) {
      if (typeof evaluation.score !== "number") continue;

      (scores[evaluation.key] ??= []).push(evaluation.score);
    }
  }

  console.log("\nAgent evaluation results");

  for (const [key, values] of Object.entries(scores)) {
    const average =
      values.reduce((total, value) => total + value, 0) / values.length;

    console.log(`${key}: ${average.toFixed(3)} (n=${values.length})`);
  }
}

main().catch((error) => {
  console.error("Agent evaluation failed", error);
  process.exitCode = 1;
});