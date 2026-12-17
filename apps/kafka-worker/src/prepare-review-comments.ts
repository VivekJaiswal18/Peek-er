import { createHash } from "node:crypto";
import type { Prisma } from "@repo/db";
import type { ReviewFinding } from "@repo/agents";

function commentFingerprint(finding: ReviewFinding): string {
  return createHash("sha256")
    .update(
      [
        finding.filePath,
        finding.line,
        finding.category,
        finding.title.trim().toLowerCase(),
      ].join(":"),
    )
    .digest("hex");
}

function shouldCreateComment(finding: ReviewFinding): boolean {
  return (
    finding.confidence >= 0.8 &&
    ["critical", "high", "medium"].includes(finding.severity)
  );
}

function commentBody(finding: ReviewFinding, fingerprint: string): string {
  return [
    `**${finding.severity.toUpperCase()} · ${finding.category}** — ${finding.title}`,
    "",
    finding.body,
    "",
    `<!-- peeker-review:${fingerprint} -->`,
  ].join("\n");
}

export async function prepareReviewComments(
  tx: Prisma.TransactionClient,
  input: {
    reviewRunId: number;
    findings: ReviewFinding[];
  },
) {
  const candidates = input.findings
    .filter(shouldCreateComment)
    .slice(0, 20);

  if (candidates.length === 0) {
    return;
  }

  await tx.reviewComment.createMany({
    data: candidates.map((finding) => {
      const fingerprint = commentFingerprint(finding);

      return {
        reviewRunId: input.reviewRunId,
        filePath: finding.filePath,
        lineNumber: finding.line,
        body: commentBody(finding, fingerprint),
        fingerprint,
        status: "pending",
      };
    }),
    skipDuplicates: true,
  });

  await tx.reviewDispatch.upsert({
    where: {
      dedupeKey: `review-comments:${input.reviewRunId}`,
    },
    create: {
      kind: "review-comments",
      dedupeKey: `review-comments:${input.reviewRunId}`,
      payload: {
        schemaVersion: 1,
        reviewRunId: input.reviewRunId,
      },
    },
    update: {
      status: "pending",
      availableAt: new Date(),
      lastError: null,
    },
  });
}