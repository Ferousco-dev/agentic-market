export type Row = Record<string, unknown>;

export interface Sql {
  run(query: string, ...params: unknown[]): Row[];
  script(statements: string): void;
  // Everything inside happens, or none of it does.
  atomic<T>(work: () => T): T;
}
