-- 005: one result per lab order (stops duplicate results from retries)
BEGIN;
CREATE UNIQUE INDEX one_result_per_lab_order ON lab_results (lab_order_id);
INSERT INTO schema_migrations (version) VALUES ('005_lab_result_rules');
COMMIT;