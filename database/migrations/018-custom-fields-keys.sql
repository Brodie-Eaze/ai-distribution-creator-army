-- Custom field keys (review fixes). A deleted field frees its key, and a query key is unique across both models,
-- because contact and registration fields share one form and one query string.
ALTER TABLE custom_fields DROP CONSTRAINT IF EXISTS custom_fields_model_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_live_key ON custom_fields(model, key) WHERE deleted_at IS NULL;
DROP INDEX IF EXISTS custom_fields_query_key;
CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_live_query_key ON custom_fields(query_key) WHERE deleted_at IS NULL;
