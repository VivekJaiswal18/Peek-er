import path from "node:path";
import crypto from "node:crypto";
import Parser from "tree-sitter";
import JavaScript from "tree-sitter-javascript";
import TypeScript from "tree-sitter-typescript";
import type {
  CodeContextItem,
  DiffHunk,
} from "./review-context";

const ENCLOSING_NODE_TYPES = new Set([
  "function_declaration",
  "function_expression",
  "arrow_function",
  "method_definition",
  "class_declaration",
  "interface_declaration",
  "type_alias_declaration",
]);

function toParserLanguage(
  language: unknown,
): Parser.Language {
  return language as Parser.Language;
}

function createParser(
  filePath: string,
): Parser | null {
  const extension = path.extname(
    filePath,
  ).toLowerCase();

  const parser = new Parser();

  if (extension === ".ts") {
    parser.setLanguage(
        toParserLanguage(
      TypeScript.typescript,
    ));
    return parser;
  }

  if (extension === ".tsx") {
    parser.setLanguage(toParserLanguage(TypeScript.tsx));
    return parser;
  }

  if (
    extension === ".js" ||
    extension === ".jsx" ||
    extension === ".mjs" ||
    extension === ".cjs"
  ) {
    parser.setLanguage(toParserLanguage(JavaScript));
    return parser;
  }

  return null;
}

function findEnclosingNode(
  root: Parser.SyntaxNode,
  lineNumber: number,
): Parser.SyntaxNode | null {
  const row = lineNumber - 1;

  let node =
    root.namedDescendantForPosition({
      row,
      column: 0,
    });

  while (node) {
    if (
      ENCLOSING_NODE_TYPES.has(node.type)
    ) {
      return node;
    }

    node = node.parent!;
  }

  return null;
}

export function buildTreeSitterItems(input: {
  path: string;
  blobSha: string;
  content: string;
  hunks: DiffHunk[];
}): CodeContextItem[] {
  const parser = createParser(input.path);

  if (!parser) {
    return [];
  }

  const tree = parser.parse(input.content);
  const items = new Map<
    string,
    CodeContextItem
  >();

  for (const hunk of input.hunks) {
    items.set(`hunk:${hunk.id}`, {
      id: `hunk:${hunk.id}`,
      path: input.path,
      blobSha: input.blobSha,
      startLine: hunk.newStart,
      endLine:
        hunk.newStart +
        Math.max(hunk.newLineCount - 1, 0),
      kind: "changed_hunk",
      reason:
        "This hunk contains lines changed by the pull request.",
      content: hunk.patch,
    });

    for (
      const changedLine of hunk.changedNewLines
    ) {
      const node = findEnclosingNode(
        tree.rootNode,
        changedLine,
      );

      if (!node) continue;

      const id = crypto
        .createHash("sha256")
        .update(
          `${input.path}:${node.startIndex}:${node.endIndex}`,
        )
        .digest("hex")
        .slice(0, 20);

      items.set(`symbol:${id}`, {
        id: `symbol:${id}`,
        path: input.path,
        blobSha: input.blobSha,
        startLine:
          node.startPosition.row + 1,
        endLine:
          node.endPosition.row + 1,
        kind: "enclosing_symbol",
        reason:
          "This function, class, or type contains a changed line.",
        content: input.content.slice(
          node.startIndex,
          node.endIndex,
        ),
      });
    }
  }

  const imports =
    tree.rootNode.namedChildren.filter(
      (node) =>
        node.type ===
          "import_statement" ||
        node.type ===
          "import_declaration",
    );

  if (imports.length > 0) {
    const content = imports
      .map((node) =>
        input.content.slice(
          node.startIndex,
          node.endIndex,
        ),
      )
      .join("\n");

    items.set(`imports:${input.path}`, {
      id: `imports:${input.path}`,
      path: input.path,
      blobSha: input.blobSha,
      startLine:
        imports[0]!.startPosition.row + 1,
      endLine:
        imports.at(-1)!.endPosition.row + 1,
      kind: "file_imports",
      reason:
        "Imports provide direct dependency context for the changed code.",
      content,
    });
  }

  return [...items.values()];
}