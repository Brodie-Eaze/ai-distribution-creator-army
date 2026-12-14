-- SLO report, read-only. Run: railway ssh -s Postgres-GMSw -- 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < scripts/slo-report.sql

BEGIN READ ONLY;
\echo sale_recording_latency_s_p95_last_30d
SELECT count(*) AS n, round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM recorded_at - ts))::numeric, 1) AS p95_s FROM payments WHERE NOT manual AND ts > now() - interval '30 days';
\echo transactional_message_lateness_s_p99_last_30d
SELECT count(*) AS n, round(percentile_cont(0.99) WITHIN GROUP (ORDER BY extract(epoch FROM sent_at - send_after))::numeric, 1) AS p99_s FROM messages WHERE transactional AND sent_at IS NOT NULL AND created_at > now() - interval '30 days';
\echo zoom_registration_latency_s_p95_last_30d
SELECT count(*) AS n, round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM updated_at - created_at))::numeric, 1) AS p95_s FROM workshop_registrants WHERE status='registered' AND created_at > now() - interval '30 days';
\echo reconcile_runs_last_30d
SELECT count(*) AS runs, coalesce(sum(failures),0) AS failures FROM attr_reconcile_runs WHERE started_at > now() - interval '30 days';
ROLLBACK;
