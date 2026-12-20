-- init.sql

BEGIN;

CREATE TABLE IF NOT EXISTS teams (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    country TEXT,
    football_data_id INTEGER UNIQUE
);

CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    position TEXT,
    team_id INT REFERENCES teams(id),
    football_data_id INTEGER UNIQUE
);

CREATE TABLE IF NOT EXISTS matches (
    id SERIAL PRIMARY KEY,
    season INTEGER,
    matchday INTEGER,
    date DATE,
    home_team_id INT REFERENCES teams(id),
    away_team_id INT REFERENCES teams(id),
    home_score INT,
    away_score INT,
    football_data_id INTEGER UNIQUE,
    kickoff_at TIMESTAMPTZ,
    status TEXT,
    football_data_updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS standings (
    season INTEGER NOT NULL,
    team_id INTEGER NOT NULL REFERENCES teams(id),
    position INTEGER NOT NULL,
    played INTEGER NOT NULL,
    won INTEGER NOT NULL,
    drawn INTEGER NOT NULL,
    lost INTEGER NOT NULL,
    goals_for INTEGER NOT NULL,
    goals_against INTEGER NOT NULL,
    goal_difference INTEGER NOT NULL,
    points INTEGER NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (season, team_id)
);

CREATE TABLE IF NOT EXISTS scorers (
    season INTEGER NOT NULL,
    player_id INTEGER NOT NULL REFERENCES players(id),
    team_id INTEGER REFERENCES teams(id),
    team_name TEXT,
    position INTEGER NOT NULL,
    goals INTEGER NOT NULL,
    assists INTEGER,
    played_matches INTEGER,
    PRIMARY KEY (season, player_id)
);

CREATE TABLE IF NOT EXISTS player_matches_in_squad (
    season INTEGER NOT NULL,
    player_id INTEGER NOT NULL REFERENCES players(id),
    matches_in_squad INTEGER NOT NULL CHECK (matches_in_squad >= 0),
    synced_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season, player_id)
);

COMMIT;
