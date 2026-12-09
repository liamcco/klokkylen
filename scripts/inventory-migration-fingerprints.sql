-- Run with psql -XqAt -v ON_ERROR_STOP=1 on both sides of the migration with writes frozen.
-- Compare original data only. JSONB canonicalizes column order and includes IDs, timestamps and foreign keys.
SET TIME ZONE 'UTC';
SELECT format(
  $query$SELECT %L, count(*), md5(coalesce(string_agg(row_data::text, E'\n' ORDER BY row_data::text COLLATE "C"), ''))
    FROM (SELECT to_jsonb(row) - ARRAY[
      'actor_name', 'payload_version', 'price_basis', 'origin', 'removed_stock_purchase_line_id',
      'resolved_quantity', 'superseded_at', 'superseded_by_count_id', 'superseded_by_stock_purchase_id'
    ] AS row_data FROM %I.%I row) original$query$,
  tablename, schemaname, tablename
)
FROM pg_catalog.pg_tables
WHERE schemaname = 'klokkylen'
ORDER BY tablename
\gexec
