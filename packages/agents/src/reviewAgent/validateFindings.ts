// import 'dotenv/config'
import type { ReviewFinding, ReviewState, ReviewGraphState, CodeContextItem, DiffHunk } from "./state";

function findingKey(finding: ReviewFinding): string {
  return [
    finding.filePath,
    finding.line,
    finding.category,
    finding.title.trim().toLowerCase(),
  ].join(":");
}

export async function validateFindings(
  state: ReviewGraphState,
): Promise<{ findings: ReviewFinding[] }> {
  // const hunksById = new Map(state.hunks.map((hunk: DiffHunk)=> [hunk.id, hunk]));
  // const itemsById = new Map(
  //   state.contextItems.map((item: CodeContextItem) => [item.id, item]),
  // );
  const hunksById = new Map<string, DiffHunk>(
  state.hunks.map((hunk: DiffHunk): [string, DiffHunk] => [hunk.id, hunk]),
);
const itemsById = new Map<string, CodeContextItem>(
  state.contextItems.map((item: CodeContextItem): [string, CodeContextItem] => [item.id, item]),
);

  const accepted = new Map<string, ReviewFinding>();

  for (const finding of state.rawFindings) {
    if (finding.confidence < 0.7) continue;

    const hunk = hunksById.get(finding.hunkId);
    if (!hunk || hunk.path !== finding.filePath) continue;

    const changedLines = state.changedLinesByPath[finding.filePath] ?? [];
    if (!changedLines.includes(finding.line)) continue;

    const evidenceSources = [
      hunk.patch,
      ...finding.contextItemIds
      //@ts-ignore
        .map((id) => itemsById.get(id)?.content)
        //@ts-ignore
        .filter((content): content is string => Boolean(content)),
    ];

    if (
      !finding.evidenceQuote.trim() ||
      !evidenceSources.some((source) =>
        source.includes(finding.evidenceQuote),
      )
    ) {
      continue;
    }

    const key = findingKey(finding);
    const previous = accepted.get(key);

    if (!previous || finding.confidence > previous.confidence) {
      accepted.set(key, finding);
    }
  }

  return {
    findings: [...accepted.values()]
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 50),
  };
}