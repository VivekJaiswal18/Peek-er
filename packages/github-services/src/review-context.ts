import { v4 } from "uuid"
import type { GithubChangedFile } from "./github-review"
import crypto from "node:crypto"

export type SpecialistAgent =
  | "bug"
  | "security";

// export type ContextChangedFile = {
//   path: string;
//   previous_path: string | null;
//   status: string;
//   blob_sha: string;
//   additions: number;
//   deletions: number;
//   patch: string | null;
// };

export type DiffHunk = {
    id: string,
    path: string,
    oldStart: number,
    oldLineCount: number,
    newStart: number,
    newLineCount: number,
    changedNewLines: number[],
    patch: string,
}
export type CodeContextItem = {
    id: string,
    path: string,
    blobSha: string,
    startLine: number,
    endLine: number,
    kind: |"changed_hunk"|"enclosing_symbol"|"file_imports",
    reason: string,
    content: string
}

export type PreparedCodeContext = {
    changedFiles: GithubChangedFile[],
    hunks: DiffHunk[],
    items: CodeContextItem[],
    changedLinesByPath: Record<string, number[]>,
    skippedFiles: Array<{path: string, reason: string}>
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseDiffHunks(patch: string, path: string): DiffHunk[]{
    const lines = patch.split("\n");
    const hunks: DiffHunk[] = []

    let current: |{
        oldStart: number;
        oldLineCount: number;
        newStart: number;
        newLineCount: number;
        oldLine: number;
        newLine: number;
        changedNewLines: number[];
        lines: string[];
    } | undefined;

    function saveCurrent(){
        if (!current) return 

        let hunkPatch = current.lines.join("\n")

    //     hunks.push({
    //         id: 34,
    //         path,
    //         oldStart: current.oldStart,
    //         oldLineCount:
    //         newStart:
    //         newLineCount:
    //         changesLine:
    //         patch:

    //     })
    // }

    hunks.push({
      id: crypto
        .createHash("sha256")
        .update(
          `${path}:${current.newStart}:${hunkPatch}`,
        )
        .digest("hex")
        .slice(0, 20),

      path,
      oldStart: current.oldStart,
      oldLineCount: current.oldLineCount,
      newStart: current.newStart,
      newLineCount: current.newLineCount,
      changedNewLines:
        current.changedNewLines,
      patch: hunkPatch,
    });
  }

  for (const line of lines) {
    const header = HUNK_HEADER.exec(line);

    if (header) {
      saveCurrent();

      const oldStart = Number(header[1]);
      const oldLineCount = Number(
        header[2] ?? 1,
      );
      const newStart = Number(header[3]);
      const newLineCount = Number(
        header[4] ?? 1,
      );

      current = {
        oldStart,
        oldLineCount,
        newStart,
        newLineCount,
        oldLine: oldStart,
        newLine: newStart,
        changedNewLines: [],
        lines: [line],
      };

      continue;
    }

    if (!current) {
      continue;
    }

    current.lines.push(line);

    if (line.startsWith("+")) {
      current.changedNewLines.push(
        current.newLine,
      );
      current.newLine += 1;
      continue;
    }

    if (line.startsWith("-")) {
      current.oldLine += 1;
      continue;
    }

    if (
      line.startsWith("\\ No newline")
    ) {
      continue;
    }

    current.oldLine += 1;
    current.newLine += 1;
  }

  saveCurrent();

  return hunks;
}

// }

// export async function reviewContext(){

// }