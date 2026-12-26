// The literal texts and identifiers of a TypeScript source, read with the TS 6 compiler API: a `+` chain is one text, a hole or other operand the name `x`.
import ts from 'typescript';

/** One text and where its pieces start in the source: `textAt` in the text is `srcAt` in the source. */
export type LiteralText = {
  readonly text: string;
  readonly map: readonly { readonly textAt: number; readonly srcAt: number }[];
};

export type SourceLiterals = {
  readonly texts: readonly LiteralText[];
  readonly identifiers: readonly { readonly at: number; readonly name: string }[];
};

type Piece = { readonly text: string; readonly srcAt: number };

const HOLE = ' x ';

const isPlus = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

const isLiteral = (node: ts.Node): boolean =>
  ts.isStringLiteral(node) ||
  ts.isNoSubstitutionTemplateLiteral(node) ||
  ts.isTemplateExpression(node);

/** The cooked pieces of `node`: a ternary counts as its first branch, any other operand as a hole. */
const piecesOf = (node: ts.Node, file: ts.SourceFile, used: Set<ts.Node>): Piece[] => {
  const at = (part: ts.Node): number => part.getStart(file) + 1;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    used.add(node);
    return [{ text: node.text, srcAt: at(node) }];
  }
  if (ts.isTemplateExpression(node)) {
    used.add(node);
    return [
      { text: node.head.text, srcAt: at(node.head) },
      ...node.templateSpans.flatMap((span) => [
        { text: HOLE, srcAt: span.expression.getStart(file) },
        { text: span.literal.text, srcAt: at(span.literal) },
      ]),
    ];
  }
  if (isPlus(node)) {
    return [...piecesOf(node.left, file, used), ...piecesOf(node.right, file, used)];
  }
  if (ts.isParenthesizedExpression(node)) {
    return piecesOf(node.expression, file, used);
  }
  if (ts.isConditionalExpression(node)) {
    return piecesOf(node.whenTrue, file, used);
  }
  return [{ text: HOLE, srcAt: node.getStart(file) }];
};

const joined = (pieces: readonly Piece[]): LiteralText => {
  const map: { textAt: number; srcAt: number }[] = [];
  let text = '';
  for (const piece of pieces) {
    map.push({ textAt: text.length, srcAt: piece.srcAt });
    text += piece.text;
  }
  return { text, map };
};

/** Every string and template literal of `src` (a `+` chain once, as a whole) and every identifier. */
export const sourceLiterals = (src: string): SourceLiterals => {
  const file = ts.createSourceFile('scan.ts', src, ts.ScriptTarget.Latest, true);
  const used = new Set<ts.Node>();
  const texts: LiteralText[] = [];
  const identifiers: { at: number; name: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      identifiers.push({ at: node.getStart(file), name: node.text });
    } else if (!used.has(node) && ((isPlus(node) && !isPlus(node.parent)) || isLiteral(node))) {
      const pieces = piecesOf(node, file, used);
      if (pieces.some((piece) => piece.text !== HOLE)) {
        texts.push(joined(pieces));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { texts, identifiers };
};
