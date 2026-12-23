CREATE TABLE reminder_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT,
    last_history_id INTEGER NOT NULL DEFAULT 0
);
INSERT INTO reminder_state(id, payload, last_history_id)
VALUES (1, NULL, (SELECT COALESCE(MAX(id), 0) FROM timer_history));
