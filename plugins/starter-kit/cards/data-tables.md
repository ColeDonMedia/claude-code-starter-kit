# Card: data tables and long lists

**When:** a screen lists records people need to find things in: tables, admin lists, search results, logs, feeds, pickers, and
any list the plan (`.claude/ui.json`) says will hold more than about 50 items.

## Rules
1. **The server sorts, filters, searches and pages** once a list can pass about 1,000 rows: the page asks for one page at a time,
   never the whole table. Below that, doing it in the browser is fine.
2. **The view lives in the URL:** sort, filters, search and page, so reload, the back button and a shared link show the same rows.
3. **Use one tested table engine, not a hand-written one per screen:** TanStack Table (`@tanstack/svelte-table` v9, Svelte 5 only; Svelte 4 stays on v8) for sorting, filtering, paging and
   column choice, with the project's own markup and `DESIGN.md` styles. TanStack Virtual (`@tanstack/svelte-virtual`) only when one screen shows more than
   about 1,000 rows at once (a log, a long picker); a 40-row list is not virtualised.
4. **Every sort has a final tiebreak on the id,** so paging never repeats or skips a row when values are equal.
5. **Search text is data:** `%`, `_` and quotes are escaped or bound, never pasted into the query.
6. **Four different states:** loading, empty ("no invoices yet" with the first action), no results for this filter (with "clear
   filters"), and failed to load (with "try again").
7. **Numbers are right-aligned with tabular figures, dates in one format,** and cut-off text has its full value one tap away.
8. **On a phone the page never scrolls sideways:** the table becomes cards, or scrolls inside its own box with the first column
   fixed. Sort headers are real buttons with `aria-sort`; a virtual list keeps `aria-rowcount` and `aria-rowindex`.

## Prove it with tests
- With 300 seeded rows the first page shows one page and the total; the next page shows the next rows with no repeats.
- Sorting by a column where many values are equal gives the same order on every load.
- A filter and page in the URL survive a reload and the back button.
- A filter with no matches shows "no results" and a clear-filters button that brings the rows back.
- Searching for `50%_off'` finds that literal text and breaks nothing.
- At 375 px wide the page does not scroll sideways.

## Common mistakes
Loading every row and paging in the browser; a view that resets on reload; offset paging with no tiebreak; user wildcards in a
LIKE query; each screen sorting a different way with its own code; virtualising a short list.
