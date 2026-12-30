import { SyntaxKind } from 'typescript/ast';
import { API } from 'typescript/sync';
import type { Program, Snapshot } from 'typescript/sync';

import type { AuditParseDiagnostic } from '../types.ts';

export const AUDIT_SOURCE_EXTENSIONS = [
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
] as const;

export function isAuditSourceFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return AUDIT_SOURCE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export function normalizeParserPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

export interface ParsedSourceFile {
  readonly fileName: string;
  readonly statements: readonly import('typescript/ast').Node[];
  readonly text: string;
  getStart(sourceFile?: unknown, includeJsDocComment?: boolean): number;
  getLineAndCharacterOfPosition(position: number): { line: number; character: number };
  forEachChild<T>(
    cbNode: (node: import('typescript/ast').Node) => T | undefined,
  ): T | undefined;
}

export interface ParsedAuditFile {
  readonly filePath: string;
  readonly text: string;
  readonly sourceFile: ParsedSourceFile;
  readonly parseDiagnostics: readonly AuditParseDiagnostic[];
}

export interface ParserInputFile {
  readonly filePath: string;
  readonly text: string;
}

export class AuditParser {
  private api: API | undefined;
  private snapshot: Snapshot | undefined;
  private program: Program | undefined;
  private disposed = false;

  parseFiles(inputs: readonly ParserInputFile[]): readonly ParsedAuditFile[] {
    if (this.disposed) {
      throw new Error('Audit parser has already been disposed.');
    }

    if (inputs.length === 0) {
      return [];
    }

    const api = (this.api ??= new API());
    const files: Record<string, string> = {};
    const paths: string[] = [];

    for (const input of inputs) {
      const normalized = normalizeParserPath(input.filePath);
      files[normalized] = input.text;
      paths.push(normalized);
    }

    const snapshot = api.createSnapshot({
      fileSystem: { kind: 'layer', files },
      createPrograms: [
        {
          rootFiles: paths,
          compilerOptions: {
            allowJs: true,
            noLib: true,
            noResolve: true,
            jsx: 1,
            target: 99,
            module: 99,
            forceConsistentCasingInFileNames: false,
            skipLibCheck: true,
          },
        },
      ],
    });
    this.snapshot = snapshot;
    const project = snapshot.getProjects()[0];
    const program =
      project === undefined ? undefined : snapshot.getProgram(project.id);
    this.program = program;

    if (program === undefined) {
      throw new Error('Parser could not create a program for the audited files.');
    }

    const diagnosticsByFile = new Map<string, AuditParseDiagnostic[]>();

    for (const diagnostic of program.getSyntacticDiagnostics()) {
      const fileName = normalizeParserPath(diagnostic.fileName ?? '');
      const list = diagnosticsByFile.get(fileName) ?? [];
      list.push({
        code: diagnostic.code,
        message: diagnostic.text || `Syntax error TS${diagnostic.code}.`,
        line: (diagnostic.startPosition?.line ?? 0) + 1,
        column: (diagnostic.startPosition?.character ?? 0) + 1,
      });
      diagnosticsByFile.set(fileName, list);
    }

    const byPath = new Map(paths.map((normalized) => [normalized, files[normalized] ?? '']));
    const parsed: ParsedAuditFile[] = [];

    for (const normalizedPath of paths) {
      const sourceFile = program.getSourceFile(normalizedPath);
      const text = byPath.get(normalizedPath);

      if (sourceFile === undefined || text === undefined) {
        throw new Error(
          `Parser could not load source file "${normalizedPath}".`,
        );
      }

      parsed.push({
        filePath: normalizedPath,
        text,
        sourceFile: sourceFile as unknown as ParsedSourceFile,
        parseDiagnostics: diagnosticsByFile.get(normalizedPath) ?? [],
      });
    }

    return parsed;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;

    try {
      this.program?.[Symbol.dispose]();
      this.snapshot?.[Symbol.dispose]();
    } finally {
      this.program = undefined;
      this.snapshot = undefined;
      this.api?.[Symbol.dispose]();
      this.api = undefined;
    }
  }
}

export function getSyntaxKindName(kind: number): string {
  return SyntaxKind[kind] ?? `SyntaxKind(${kind})`;
}

export function lineAndColumn(
  sourceFile: ParsedSourceFile,
  position: number,
): { line: number; column: number } {
  const safePosition = Math.max(0, Math.min(position, sourceFile.text.length));
  const result = sourceFile.getLineAndCharacterOfPosition(safePosition);
  return { line: result.line + 1, column: result.character + 1 };
}
