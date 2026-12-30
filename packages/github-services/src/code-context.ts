import {
  GithubChangedFile, fetchGitBlob
} from "./github-review";
import {
  parseDiffHunks,
} from "./review-context";
import {
  buildTreeSitterItems,
} from "./tree-sitter-context";
import type {
  CodeContextItem,
  DiffHunk,
  PreparedCodeContext,
} from "./review-context";

const MAXIMUM_AST_FILES = 50;
const MAXIMUM_CONTEXT_CHARACTERS =
  100_000;
  // 600_000;

function isGeneratedFile(path: string): boolean {
  return (
    path.includes("/dist/") ||
    path.includes("/build/") ||
    path.includes("/vendor/") ||
    path.includes("/node_modules/") ||
    path.endsWith(".min.js") ||
    path.endsWith(".map")
  );
}

function isSupportedSourceFile(
  path: string,
): boolean {
  return /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(
    path,
  );
}

export async function buildCodeContext(input: {
  owner: string;
  repo: string;
  token: string;
  changedFiles: GithubChangedFile[];
}): Promise<PreparedCodeContext> {
  const hunks: DiffHunk[] = [];
  const items: CodeContextItem[] = [];
  const skippedFiles:
    PreparedCodeContext["skippedFiles"] = [];

  const changedLinesByPath: Record<
    string,
    number[]
  > = {};

  let totalContextCharacters = 0;
  let parsedFileCount = 0;

  for (const file of input.changedFiles) {
    if (!file.patch) {
      skippedFiles.push({
        path: file.path,
        reason:
          "GitHub did not provide a text patch.",
      });
      continue;
    }

    const fileHunks = parseDiffHunks(
      file.patch,
      file.path,
    );

    hunks.push(...fileHunks);

    changedLinesByPath[file.path] = [
      ...new Set(
        fileHunks.flatMap(
          (hunk) => hunk.changedNewLines,
        ),
      ),
    ];

    if (
      file.status === "removed" ||
      isGeneratedFile(file.path) ||
      !isSupportedSourceFile(file.path)
    ) {
      skippedFiles.push({
        path: file.path,
        reason:
          "File is removed, generated, or uses an unsupported language.",
      });
      continue;
    }

    if (
      parsedFileCount >= MAXIMUM_AST_FILES
    ) {
      skippedFiles.push({
        path: file.path,
        reason:
          "Tree-sitter file limit reached.",
      });
      continue;
    }

    let content: string;

    try {
      content = await fetchGitBlob(
        input.owner, input.repo, input.token, file.blob_sha, 900_000,
      );
    } catch (error) {
      skippedFiles.push({
        path: file.path,
        reason:
          error instanceof Error
            ? error.message
            : "Could not fetch file content.",
      });
      continue;
    }

    const fileItems =
      buildTreeSitterItems({
        path: file.path,
        blobSha: file.blob_sha,
        content,
        hunks: fileHunks,
      });

    for (const item of fileItems) {
      if (
        totalContextCharacters +
          item.content.length >
        MAXIMUM_CONTEXT_CHARACTERS
      ) {
        skippedFiles.push({
          path: file.path,
          reason:
            "Total review context limit reached.",
        });
        break;
      }

      items.push(item);
      totalContextCharacters +=
        item.content.length;
    }

    parsedFileCount += 1;
  }

  return {
    changedFiles: input.changedFiles,
    hunks,
    items,
    changedLinesByPath,
    skippedFiles,
  };
}