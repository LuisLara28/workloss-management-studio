/**
 * Cognos text exports: UTF-16 little endian with a byte-order mark, tab-delimited, fields optionally quoted with
 * double quotes ("" is a literal quote inside a quoted field; a quoted field may hold tabs and line breaks).
 * A real delimited-text parser: never split on a separator character, never trim, never convert anything.
 */
export const PARSER_VERSION = 'utf16-tsv-1';

export class TsvError extends Error {
  constructor(message: string, readonly line?: number) {
    super(message);
  }
}

/** Decodes UTF-16 LE text that starts with its byte-order mark (FF FE). Anything else is refused. */
export function decodeUtf16Le(bytes: Uint8Array): string {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xfe) {
    throw new TsvError('The file is not UTF-16 LE with a byte-order mark (FF FE), as Cognos exports it.');
  }
  if (bytes.length % 2 !== 0) throw new TsvError('The file has an odd number of bytes for UTF-16.');
  return new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(2));
}

export interface ParsedTsv {
  header: string[];
  /** Data records with the physical line each starts on (header = line 1). */
  rows: { line: number; fields: string[] }[];
}

/** Parses tab-separated records; the last line break and fully empty lines at the end are not records. */
export function parseTsv(text: string): ParsedTsv {
  const records: { line: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let atFieldStart = true;
  let line = 1;
  let recordLine = 1;
  const endField = () => {
    fields.push(field);
    field = '';
    atFieldStart = true;
  };
  const endRecord = () => {
    endField();
    records.push({ line: recordLine, fields });
    fields = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && atFieldStart) {
      quoted = true;
      atFieldStart = false;
      continue;
    }
    if (ch === '\t') {
      endField();
      continue;
    }
    if (ch === '\r' && text[i + 1] === '\n') continue;
    if (ch === '\n') {
      endRecord();
      line++;
      recordLine = line;
      continue;
    }
    field += ch;
    atFieldStart = false;
  }
  if (quoted) throw new TsvError('A quoted field is not closed before the end of the file.', recordLine);
  if (field !== '' || fields.length) endRecord();
  // Trailing empty lines carry no data.
  while (records.length && records[records.length - 1]!.fields.length === 1 && records[records.length - 1]!.fields[0] === '') records.pop();
  const [head, ...rows] = records;
  if (!head) throw new TsvError('The file has no header row.');
  return { header: head.fields, rows };
}
