export type FilterOperator = "eq" | "neq" | "ilike" | "gte" | "lte" | "in" | "or" | "is";

export type QueryFilter = [string, FilterOperator, unknown];

export type QuerySpec = {
  select: string;
  filters?: QueryFilter[];
  order?: Array<[string, boolean]>;
  limit?: number;
};

export type QueryAdapter = {
  query(source: string, spec: QuerySpec): Promise<{ data: unknown[] | unknown | null; error?: unknown }>;
  rpc?(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error?: unknown }>;
};

type Builder = PromiseLike<{ data: unknown[] | unknown | null; error?: unknown }> & {
  eq(column: string, value: unknown): Builder;
  neq(column: string, value: unknown): Builder;
  ilike(column: string, value: unknown): Builder;
  gte(column: string, value: unknown): Builder;
  lte(column: string, value: unknown): Builder;
  in(column: string, values: unknown[]): Builder;
  is(column: string, value: unknown): Builder;
  or(filters: string): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
};

type SupabaseClientLike = {
  from(source: string): { select(columns: string): Builder };
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error?: unknown }>;
};

export function applyFilters(builder: Builder, filters: QueryFilter[] = []) {
  let next = builder;
  for (const [column, operator, value] of filters) {
    if (operator === "eq") next = next.eq(column, value);
    else if (operator === "neq") next = next.neq(column, value);
    else if (operator === "ilike") next = next.ilike(column, value);
    else if (operator === "gte") next = next.gte(column, value);
    else if (operator === "lte") next = next.lte(column, value);
    else if (operator === "in") next = next.in(column, Array.isArray(value) ? value : [value]);
    else if (operator === "is") next = next.is(column, value);
    else if (operator === "or") next = next.or(String(value));
  }
  return next;
}

export function supabaseQueryAdapter(client: unknown): QueryAdapter {
  const supabase = client as SupabaseClientLike;
  return {
    async query(source, spec) {
      let builder = applyFilters(supabase.from(source).select(spec.select), spec.filters);
      for (const [column, ascending] of spec.order || []) builder = builder.order(column, { ascending });
      if (spec.limit) builder = builder.limit(spec.limit);
      return builder;
    },
    async rpc(fn, args) {
      return supabase.rpc(fn, args);
    },
  };
}

/** A filter that can never match: used when the caller has no visible rows for a source. */
export const NO_ROWS: QueryFilter = ["id", "eq", "00000000-0000-0000-0000-000000000000"];
