// The same order of choice as weightFor (production-calc), for queries: the job (this run), then the order line, then the product.
export const weightSql = (job: string, line: string, product: string) => `coalesce(nullif(${job}.piece_weight_gpm, 0), nullif(${line}.piece_weight_gpm, 0), nullif(${product}.piece_weight_gpm, 0))`;
