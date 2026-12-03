CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY,
  sent_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  major TEXT NOT NULL,
  year TEXT NOT NULL,
  reasons TEXT,
  fits_interests INTEGER NOT NULL,
  fits_skills INTEGER NOT NULL,
  fits_career INTEGER NOT NULL,
  changing_major TEXT NOT NULL,
  strengths TEXT,
  career_goal TEXT,
  would_use_app TEXT NOT NULL,
  app_wish TEXT,
  email TEXT
);
