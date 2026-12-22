export type Row = Record<string, unknown>;

export interface Sql {
  run(query: string, ...params: unknown[]): Row[];
  script(statements: string): void;
}
