-- Installed in CI before the browser tests (#406): every change to a Version row, every move or loss of the file
-- cache row of a Version's file, and every background job run, each with when and by which statement, so that a
-- Version that goes missing mid-run shows what took it. The browser job dumps it when a test fails.
CREATE TABLE IF NOT EXISTS deliver_e2e_audit (
	at timestamptz NOT NULL DEFAULT clock_timestamp(),
	tbl text NOT NULL,
	op text NOT NULL,
	old jsonb,
	new jsonb,
	query text,
	backend int NOT NULL DEFAULT pg_backend_pid()
);
-- Nextcloud writes with an account of its own, made at install
GRANT SELECT, INSERT ON deliver_e2e_audit TO PUBLIC;

CREATE OR REPLACE FUNCTION deliver_e2e_audit_versions() RETURNS trigger AS $$
BEGIN
	-- Derived media fill in many columns; only what decides whether a Version shows and plays counts
	IF TG_OP = 'UPDATE' AND OLD.state = NEW.state AND OLD.asset_id = NEW.asset_id AND OLD.file_id = NEW.file_id
		AND OLD.number = NEW.number AND OLD.project_id IS NOT DISTINCT FROM NEW.project_id
		AND OLD.playable IS NOT DISTINCT FROM NEW.playable THEN
		RETURN NULL;
	END IF;
	INSERT INTO deliver_e2e_audit (tbl, op, old, new, query)
	VALUES ('versions', TG_OP, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
		CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END, current_query());
	RETURN NULL;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS deliver_e2e_audit ON oc_deliver_versions;
CREATE TRIGGER deliver_e2e_audit AFTER INSERT OR UPDATE OR DELETE ON oc_deliver_versions
	FOR EACH ROW EXECUTE FUNCTION deliver_e2e_audit_versions();

CREATE OR REPLACE FUNCTION deliver_e2e_audit_files() RETURNS trigger AS $$
BEGIN
	IF (TG_OP = 'DELETE' OR OLD.path IS DISTINCT FROM NEW.path OR OLD.storage IS DISTINCT FROM NEW.storage)
		AND EXISTS (SELECT 1 FROM oc_deliver_versions WHERE file_id = OLD.fileid) THEN
		INSERT INTO deliver_e2e_audit (tbl, op, old, new, query)
		VALUES ('filecache', TG_OP, jsonb_build_object('fileid', OLD.fileid, 'storage', OLD.storage, 'path', OLD.path),
			CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE jsonb_build_object('storage', NEW.storage, 'path', NEW.path) END, current_query());
	END IF;
	RETURN NULL;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS deliver_e2e_audit ON oc_filecache;
CREATE TRIGGER deliver_e2e_audit AFTER UPDATE OR DELETE ON oc_filecache
	FOR EACH ROW EXECUTE FUNCTION deliver_e2e_audit_files();

-- Web cron runs one job per page load: which one started when (and how long it took, where that changed)
CREATE OR REPLACE FUNCTION deliver_e2e_audit_jobs() RETURNS trigger AS $$
BEGIN
	IF OLD.last_run IS DISTINCT FROM NEW.last_run OR OLD.execution_duration IS DISTINCT FROM NEW.execution_duration THEN
		INSERT INTO deliver_e2e_audit (tbl, op, old, new)
		VALUES ('jobs', CASE WHEN OLD.last_run IS DISTINCT FROM NEW.last_run THEN 'START' ELSE 'END' END,
			jsonb_build_object('id', OLD.id, 'class', OLD.class), jsonb_build_object('duration', NEW.execution_duration));
	END IF;
	RETURN NULL;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS deliver_e2e_audit ON oc_jobs;
CREATE TRIGGER deliver_e2e_audit AFTER UPDATE ON oc_jobs
	FOR EACH ROW EXECUTE FUNCTION deliver_e2e_audit_jobs();
