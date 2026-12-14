---
name: content-rewards-view-sync
description: Fetch public posts and view counts for every active Creator Army social account, and for campaign posts, through MCP connectors (for example an Apify actor), and post them to the app's ingest endpoint. Use when asked to "sync campaign views", "sync accounts", "run the view sync", or on the scheduled task.
---

# Content Rewards view sync

Two passes. The account pass asks the app which social accounts the owner has activated, lists each account's public posts and view counts through the MCP connector set for its platform, and sends them back. The post pass reads the campaign posts the app wants counted and sends their counts. The app decides what to keep and refuses anything for an account that is not active. This skill sees public handles and profile links only, never creator names or emails, and never moves money.

Run it as a Claude scheduled task. Scheduled tasks only run while the Claude Mac app is open.

## Before the first run

1. In the console, open Connectors, then Claude MCP skill. Press Issue token. Copy the token once.
2. Store it in the macOS Keychain. Run this in Terminal yourself and paste the token at the prompt, so it never sits in a file or in chat:
   `security add-generic-password -s creator-army-ingest -a creator-army -w`
   Then, under MCP tokens on the same page, issue a token with only the `accounts:read` scope and store it the same way:
   `security add-generic-password -s creator-army-mcp -a creator-army -w`
3. Turn the Claude MCP skill connector on in the console. Leave Auto-verify off unless you want counts to skip review.
4. Fill in `config.json` beside this file. Every value is your choice. Empty means not set, and the run stops with a message naming what is missing.
   - `base_url`: the app's public address, for example the Railway URL, with no trailing slash.
   - `batch_size`: how many snapshots go in one POST. Keep each request body under 20,000 bytes.
   - `request_gap_seconds`: the wait between requests. The app allows 5 requests per 10 minutes per token today, so space them to fit.
   - `platforms.<name>.mcp_tool`: the MCP tool or Apify actor to call for that platform. Leave a platform empty to skip it.
   - `input_field`, `url_field`, `views_field`: the actor input field that takes the list of post URLs, and the result fields holding the post URL and the view count.
   - `platforms.<name>.profile_tool` and `profile_input_field`: the MCP tool or Apify actor that lists an account's posts from its profile link, and the input field that takes the list of profile links. Leave `profile_tool` empty to skip the account pass for that platform.
   - `posted_field`, `followers_field`: optional result fields holding when a post went up and the account's follower count.

## Steps

1. Read `config.json`. Stop with a clear message if `base_url`, `batch_size` or `request_gap_seconds` is empty.
2. Read both tokens at run time: `security find-generic-password -s creator-army-ingest -w` and `security find-generic-password -s creator-army-mcp -w`. Hold them in shell variables only. Never print them, write them to a file, put them in a URL, or include them in the session report. If a command fails, stop and say which Keychain item is missing.

### Account pass

A. List the active accounts from the owner MCP endpoint:
   `POST {base_url}/mcp` with headers `Authorization: Bearer <mcp token>`, `Content-Type: application/json`, and body
   `{ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "list_active_accounts", "arguments": { "intent": "Scheduled view sync" } } }`.
   The answer's `result.structuredContent.items` is a list of `{ "account_id", "platform", "handle", "profile_url", "last_sync_at" }`. Only active accounts are listed. Do not send the MCP origin header from a browser; call it from the shell.
B. For each account whose platform has a `profile_tool`, call that tool with the account's `profile_url` only, in the field named by `profile_input_field`.
C. From the results, keep items whose `url_field` is a post link on that platform and whose `views_field` is a whole number of zero or more. Count the rest as drops. Note the fetch time once per call as an ISO 8601 UTC string.
D. Build one entry per account:
   `{ "account_id": <number>, "followers": <whole number, only if followers_field gave one>, "posts": [ { "external_id": "<run id>:<post url>", "post_url": "<url>", "posted_at": "<from posted_field, or leave it out>", "views": <whole number>, "observed_at": "<fetch time>" } ] }`
E. POST the entries to `{base_url}/api/connectors/views` with the ingest token, a fresh `X-CA-Timestamp`, and body `{ "accounts": [ ... ] }`. Keep at most 50 accounts and 200 posts in one request, and wait `request_gap_seconds` between requests.
F. Each answer has `accounts: [ { "account_id", "result", "reason", "posts": [ { "external_id", "result", "reason" } ] } ]`. An account refused with `account_not_active` was suspended since step A. That is expected; do not retry it.

### Post pass

3. Fetch the work list:
   `GET {base_url}/api/connectors/work` with headers `Authorization: Bearer <token>` and `X-CA-Timestamp: <unix seconds now>`.
   The answer is `{ "posts": [ { "submission_id", "platform", "post_url", "tracking_ends_at" } ] }`. A 401 means the token is wrong, revoked, or the connector is off. A 429 means wait and try later.
4. Group the posts by platform. Skip any platform with no `mcp_tool` in `config.json`.
5. For each platform, call its MCP tool with the post URLs only, in the field named by `input_field`. Send nothing else about the post.
6. Note the time of the fetch once per platform call as an ISO 8601 UTC string. Make a run id once per run (for example the start time in seconds).
7. Match each result back to its post by comparing `url_field` with `post_url`. For each match build:
   `{ "external_id": "<run id>:<submission_id>", "submission_id": <number>, "post_url": "<post_url from the work list>", "views": <whole number>, "observed_at": "<fetch time>" }`
   Drop any item whose view count is not a whole number of zero or more. Count the drops.
8. POST the snapshots in batches of `batch_size`:
   `POST {base_url}/api/connectors/views` with `Authorization: Bearer <token>`, `Content-Type: application/json`, and a fresh `X-CA-Timestamp` for every request. Body: `{ "snapshots": [ ... ] }`. Wait `request_gap_seconds` between requests.
9. Each answer is `{ "results": [ { "external_id", "result", "reason" } ] }`. Results are `accepted`, `duplicate` (already stored, a re-run is harmless), `stale` (an older count than one already stored), or `refused` with a reason.
10. Report to the session: active accounts read, posts found per platform, posts in the work list, counts sent, and the number of each result and refusal reason, plus dropped items. Do not list handles or post URLs next to anything else, and never print a token.

## Contract

The request and response shapes are in `backend/lib/connectors/` (the `/api/connectors/views` and `/api/connectors/work` handlers, routed from `backend/server.js`). The `external_id` scheme `<run id>:<submission_id>` makes a repeat of the same fetch a no-op on the server.

## What this does not do

It does not judge whether views are real. Public counts can include bought or bot views, and scrapers can lag or break. The owner still reviews posts, and earnings wait out the hold period before they can be paid.
