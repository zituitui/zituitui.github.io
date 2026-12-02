CREATE TABLE visitor_cities (
  region TEXT NOT NULL,
  subdivision TEXT NOT NULL,
  city TEXT NOT NULL COLLATE NOCASE,
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  pageviews INTEGER NOT NULL CHECK (pageviews > 0),
  PRIMARY KEY (region, subdivision, city)
) WITHOUT ROWID;
