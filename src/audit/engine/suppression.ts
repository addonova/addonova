import { getComments } from '../parser/ast-utils.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';
import type { AuditSuppression } from '../types.ts';

const DIRECTIVE_PREFIX = 'addonova-audit-';
const NEXT_LINE = 'disable-next-line';
const DISABLE = 'disable';
const ENABLE = 'enable';
const UNTIL_PATTERN = /\buntil:\s*(\d{4}-\d{2}-\d{2})\b/;

export interface SuppressionCheck {
  readonly suppressed: boolean;
  readonly reason?: string;
}

export class SuppressionIndex {
  private readonly nextLine = new Map<string, AuditSuppression[]>();
  private readonly ranges: {
    readonly startLine: number;
    readonly endLine: number;
    readonly ruleId: string;
    readonly reason?: string;
    readonly expiresOn?: string;
  }[] = [];
  constructor(
    suppressions: readonly AuditSuppression[],
    fileLineCount: number,
    today = new Date().toISOString().slice(0, 10),
  ) {
    const active = new Map<string, AuditSuppression>();

    for (const suppression of suppressions) {
      if (suppression.expiresOn !== undefined && suppression.expiresOn < today) {
        continue;
      }

      if (suppression.kind === 'next-line') {
        const key = String(suppression.line + 1);
        const existing = this.nextLine.get(key) ?? [];
        existing.push(suppression);
        this.nextLine.set(key, existing);
        continue;
      }

      if (suppression.kind === 'disable') {
        active.set(suppression.ruleId, suppression);
        continue;
      }

      if (suppression.kind === 'enable') {
        const started = active.get(suppression.ruleId);

        if (started !== undefined) {
          this.ranges.push({
            startLine: started.line,
            endLine: suppression.line,
            ruleId: started.ruleId,
            ...(started.reason === undefined ? {} : { reason: started.reason }),
            ...(started.expiresOn === undefined ? {} : { expiresOn: started.expiresOn }),
          });
          active.delete(suppression.ruleId);
        }
      }
    }

    for (const started of active.values()) {
      this.ranges.push({
        startLine: started.line,
        endLine: fileLineCount,
        ruleId: started.ruleId,
        ...(started.reason === undefined ? {} : { reason: started.reason }),
      });
    }
  }

  check(ruleId: string, line: number): SuppressionCheck {
    for (const suppression of this.nextLine.get(String(line)) ?? []) {
      if (suppression.ruleId === ruleId) {
        return {
          suppressed: true,
          ...(suppression.reason === undefined ? {} : { reason: suppression.reason }),
        };
      }
    }

    for (const range of this.ranges) {
      if (
        range.ruleId === ruleId &&
        line > range.startLine &&
        line <= range.endLine
      ) {
        return {
          suppressed: true,
          ...(range.reason === undefined ? {} : { reason: range.reason }),
        };
      }
    }

    return { suppressed: false };
  }
}

export function parseSuppressions(file: ParsedAuditFile): readonly AuditSuppression[] {
  const suppressions: AuditSuppression[] = [];

  for (const comment of getComments(file)) {
    const text = comment.text
      .replace(/^\/\*+/, '')
      .replace(/\*+\/$/, '')
      .replace(/^\/\//, '')
      .split('\n')
      .map((line) => line.replace(/^\s*\*?\s?/, '').trim())
      .join(' ')
      .trim();

    if (!text.startsWith(DIRECTIVE_PREFIX)) {
      continue;
    }

    const body = text.slice(DIRECTIVE_PREFIX.length).trim();
    const [directivePart, ...rest] = splitReason(body);
    const parsedDirective = parseMetadata(directivePart);
    const tokens = parsedDirective.remainder.split(/\s+/).filter(Boolean);
    const directive = tokens.shift();

    if (
      directive !== NEXT_LINE &&
      directive !== DISABLE &&
      directive !== ENABLE
    ) {
      continue;
    }

    const ruleIds = tokens
      .join(' ')
      .split(/[\s,]+/)
      .map((token) => token.trim())
      .filter((token) => /^[a-z][a-z0-9-]*$/.test(token));

    if (ruleIds.length === 0) {
      continue;
    }

    const trailing = parseMetadata(rest.join(' '));
    const reason = trailing.reason;
    const expiresOn = trailing.expiresOn ?? parsedDirective.expiresOn;
    const kind =
      directive === NEXT_LINE ? 'next-line' : directive === DISABLE ? 'disable' : 'enable';

    for (const ruleId of ruleIds) {
      suppressions.push({
        ruleId,
        kind,
        line: comment.line,
        column: 1,
        ...(reason === undefined ? {} : { reason }),
        ...(expiresOn === undefined ? {} : { expiresOn }),
      });
    }
  }

  return suppressions;
}

function splitReason(body: string): [string, string[]] {
  const separator = body.search(/\s+--\s+/);
  if (separator === -1) {
    return [body, []];
  }
  return [body.slice(0, separator), [body.slice(separator + 4).trim()]];
}

function parseMetadata(text: string): {
  readonly remainder: string;
  readonly reason?: string;
  readonly expiresOn?: string;
} {
  if (text.length === 0) {
    return { remainder: '' };
  }

  const match = UNTIL_PATTERN.exec(text);
  const expiresOn = match?.[1];
  const remainder = (match === null
    ? text
    : `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`
  )
    .replace(/\s+/g, ' ')
    .trim();

  return {
    remainder,
    ...(remainder.length > 0 ? { reason: remainder } : {}),
    ...(expiresOn === undefined ? {} : { expiresOn }),
  };
}
