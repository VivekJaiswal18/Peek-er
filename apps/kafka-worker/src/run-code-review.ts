import { createHash } from "node:crypto";
import { prisma } from "@repo/db";
import { reviewGraph } from "@repo/agents";
import type { PreparedCodeContext } from "@repo/github-services";
import {prepareReviewComments} from "./prepare-review-comments"

function findingFingerprint(finding: {
  filePath: string;
  line: number;
  category: string;
  title: string;
}) {
  return createHash("sha256")
    .update(
      `${finding.filePath}:${finding.line}:${finding.category}:${finding.title
        .trim()
        .toLowerCase()}`,
    )
    .digest("hex");
}

function riskLevel(findings: Array<{ severity: string }>) {
  if (findings.some((finding) => finding.severity === "critical")) /*return "high";*/ return "critical"
  if (findings.some((finding) => finding.severity === "high")) return "high";
  if (findings.some((finding) => finding.severity === "medium")) return "medium";
  return "low";
}

export async function runCodeReview(input: {
  reviewRunId: number;
  workerId: string;
  repositoryName: string;
  pullNumber: number;
  workspaceRoot: string;
  headSha: string;
  preparedCodeContext: PreparedCodeContext;
}) {
  const result = await reviewGraph.invoke({
    reviewRunId: input.reviewRunId,
    repositoryName: input.repositoryName,
    pullNumber: input.pullNumber,
    headSha: input.headSha,

    changedFiles: input.preparedCodeContext.changedFiles,
    hunks: input.preparedCodeContext.hunks,
    contextItems: input.preparedCodeContext.items,
    changedLinesByPath: input.preparedCodeContext.changedLinesByPath,
  });

  await prisma.$transaction(async (tx) => {
    const completed = await tx.reviewRun.updateMany({
      where: {
        id: input.reviewRunId,
        status: "running",
        processingWorkerId: input.workerId,
      },
      data: {
        status: "completed",
        summary: result.summary,
        riskLevel: riskLevel(result.findings),
        finishedAt: new Date(),
        processingWorkerId: null,
        processingExpireAt: null,
        errorMessage: null, //could be result.error for failed atmpt
      },
    });

    if (completed.count === 0) return;

    await tx.reviewFinding.deleteMany({
      where: { reviewRunId: input.reviewRunId },
    });

    if (result.findings.length > 0) {
      await tx.reviewFinding.createMany({
        data: result.findings.map((finding) => ({
          reviewRunId: input.reviewRunId,
          filePath: finding.filePath,
          lineStart: finding.line,
          lineEnd: finding.line,
          severity: finding.severity,
          category: finding.category,
          title: finding.title,
          body: finding.body,
          confidence: finding.confidence,
          fingerprint: findingFingerprint(finding),
        })),
      });
      await prepareReviewComments(tx, {
      reviewRunId: input.reviewRunId,
      findings: result.findings,
      });
    }
  });

  return result;
}