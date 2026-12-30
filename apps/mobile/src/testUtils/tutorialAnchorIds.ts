// CP-R2 (ajustes) — Ids das <TutorialAnchor> de um arquivo, lidos pela árvore
// do TypeScript (como o fonts.guard.test.ts), sem depender da ordem das props
// nem de quebra de linha. Usado pelos testes de âncoras do R1 e do R2.
//
// Vale `id="x"`, `id={'x'}` e `id={`x`}` (sem variável). Um id que não dá para
// saber pelo código (variável, condicional) falha com o arquivo e a linha: o
// teste de âncoras precisa enxergar cada id escrito.
import { readFileSync } from 'fs';
import { join } from 'path';
import * as ts from 'typescript';

const ANCHOR_TAG = 'TutorialAnchor';

function literalOf(initializer: ts.JsxAttributeValue | undefined): string | undefined {
  if (initializer === undefined) return undefined;
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    const expression = initializer.expression;
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
  }
  return undefined;
}

/** Ids das âncoras do código, na ordem em que aparecem. */
export function tutorialAnchorIdsInSource(fileName: string, source: string): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const ids: string[] = [];
  const visit = (node: ts.Node) => {
    const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : undefined;
    if (opening && opening.tagName.getText() === ANCHOR_TAG) {
      const where = `${fileName}:${file.getLineAndCharacterOfPosition(opening.getStart()).line + 1}`;
      const idAttribute = opening.attributes.properties.find(
        (attribute): attribute is ts.JsxAttribute => ts.isJsxAttribute(attribute) && attribute.name.getText() === 'id'
      );
      if (!idAttribute) throw new Error(`<${ANCHOR_TAG}> sem id em ${where}`);
      const id = literalOf(idAttribute.initializer);
      if (id === undefined) throw new Error(`<${ANCHOR_TAG}> com id que não dá para ler pelo código em ${where}`);
      ids.push(id);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return ids;
}

/** Ids das âncoras de um arquivo de `src/` (caminho relativo a `src`). */
export function tutorialAnchorIdsInFile(srcDir: string, relativePath: string): Set<string> {
  return new Set(tutorialAnchorIdsInSource(relativePath, readFileSync(join(srcDir, relativePath), 'utf8')));
}
