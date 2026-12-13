-- MCP keys may carry kit:write, used by scripts/kit-batch.js for weekly content kit batches.
ALTER TABLE connector_tokens DROP CONSTRAINT IF EXISTS connector_tokens_scopes_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_scopes_check CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY[
  'views:write','campaigns:read','submissions:read','submissions:review','accounts:read','accounts:write','kit:write',
  'creators:read','events:read','registrations:read','attendance:read','commissions:read','payouts:read','webhooks:write']::text[]);
