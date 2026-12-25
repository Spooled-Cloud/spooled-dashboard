/** Collects the rows of consecutive pages, leaving out ids seen before. */
function rowCollector<T>(idOf: (row: T) => string) {
  const rows: T[] = [];
  const seen = new Set<string>();
  return {
    rows,
    /** How many of these rows were new. */
    add(page: T[]): number {
      const before = rows.length;
      for (const row of page) {
        const id = idOf(row);
        if (seen.has(id)) continue;
        seen.add(id);
        rows.push(row);
      }
      return rows.length - before;
    },
  };
}

/**
 * Walk a list endpoint that pages with `limit` / `offset` and sends no total or `X-Has-More`
 * (`GET /workflows`, `GET /schedules`). A page shorter than `pageSize` is the last one.
 *
 * Rows are de-duplicated by id: a row created while the walk runs shifts later pages by one
 * (newest-first order), and an older backend that ignores `offset` repeats the first page.
 * A page that adds no new id ends the walk, and so does `maxPages`.
 */
export async function fetchAllPages<T>(
  fetchPage: (limit: number, offset: number) => Promise<T[]>,
  idOf: (row: T) => string,
  pageSize: number,
  maxPages: number
): Promise<T[]> {
  const collected = rowCollector(idOf);
  let offset = 0;

  for (let page = 0; page < maxPages; page++) {
    const data = await fetchPage(pageSize, offset);
    const pageRows = Array.isArray(data) ? data : [];
    const added = collected.add(pageRows);
    if (added === 0 || pageRows.length < pageSize) break;
    offset += pageRows.length;
  }

  return collected.rows;
}

export interface PagedList<T> {
  rows: T[];
  /** False when the server has, or may have, more rows than these. */
  complete: boolean;
}

/**
 * Walk a list endpoint that says with `X-Has-More` whether another page follows (`GET /queues`,
 * `GET /workers`). Only `true` asks for the next page: a server without the header may ignore
 * `offset` and answer with the same rows again, so there the first page is all that is read.
 */
export async function fetchPagesWithHasMore<T>(
  fetchPage: (limit: number, offset: number) => Promise<{ data: T[]; headers: Headers }>,
  idOf: (row: T) => string,
  pageSize: number,
  maxPages: number
): Promise<PagedList<T>> {
  const collected = rowCollector(idOf);
  let offset = 0;

  for (let page = 0; page < maxPages; page++) {
    const { data, headers } = await fetchPage(pageSize, offset);
    const pageRows = Array.isArray(data) ? data : [];
    const added = collected.add(pageRows);
    const header = headers.get('x-has-more')?.trim().toLowerCase();
    if (header === 'false') return { rows: collected.rows, complete: true };
    if (header !== 'true') {
      // Without the header only a short page says that nothing follows.
      return { rows: collected.rows, complete: pageRows.length < pageSize };
    }
    if (added === 0) break;
    offset += pageRows.length;
  }

  return { rows: collected.rows, complete: false };
}
