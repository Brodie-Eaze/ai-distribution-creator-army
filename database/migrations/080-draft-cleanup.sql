-- Draft videos to check and, if no draft uses them, delete from disk. Written before a video gets its real name and when a creator is erased,
-- so a crash or a failed delete never loses track of one.
CREATE TABLE IF NOT EXISTS draft_cleanup (
  creator_id bigint NOT NULL REFERENCES creators(id), file text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (creator_id, file)
);
