// 课程、预设与编辑器使用不同的语法开关，每次调用独立配置。
export type YamlTags = 'scalar' | 'expression';
export interface YamlParseOptions {
  file?: string;
  tags?: YamlTags;
  blockScalars?: boolean;
  plainScalarContinuation?: boolean;
  quotedScalarContinuation?: boolean;
  flowCollectionContinuation?: boolean;
  documentMarkers?: boolean;
  rejectDuplicateKeys?: boolean;
}

export class YamlParseError extends Error {
  declare file: string;
  declare line: number;
  declare column: number;
  declare text: string;
  constructor(file: string, line: number, column: number, text: string | null, reason: string) {
    const excerpt = text == null ? '' : '\n    ' + text;
    super([file, line, column].join(':') + ': ' + reason + excerpt);
    Object.assign(this, { name: 'YamlParseError', file, line, column, text: text ?? '' });
  }
}
