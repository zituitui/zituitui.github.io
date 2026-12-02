CREATE TABLE daily_pageviews (
  day TEXT NOT NULL,
  region TEXT NOT NULL,
  pageviews INTEGER NOT NULL CHECK (pageviews > 0),
  PRIMARY KEY (day, region)
) WITHOUT ROWID;
