import argparse
import json
import os
from contextlib import closing
from datetime import date, datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import psycopg2
from psycopg2.extras import execute_values

from app.db import get_connection


COMPETITION_URL = "https://api.football-data.org/v4/competitions/PL"


def fetch_collection(resource, filters, token):
    url = f"{COMPETITION_URL}/{resource}"
    if filters:
        url = f"{url}?{urlencode(filters)}"

    request = Request(url, headers={"Accept": "application/json"})
    request.add_unredirected_header("X-Auth-Token", token)
    try:
        with urlopen(request, timeout=20) as response:
            payload = json.load(response)
    except HTTPError as error:
        raise RuntimeError(f"Football-Data.org {resource} returned HTTP {error.code}") from error
    except (TimeoutError, URLError) as error:
        raise RuntimeError(f"Could not fetch {resource} from Football-Data.org: {error}") from error

    if not isinstance(payload, dict) or not isinstance(payload.get(resource), list):
        raise ValueError(f"Football-Data.org response did not contain a {resource} list")
    return payload[resource]


def save_teams(cursor, teams):
    rows = [
        (team["id"], team["name"], (team.get("area") or {}).get("name"))
        for team in sorted(teams, key=lambda team: team["id"])
    ]
    team_ids = execute_values(
        cursor,
        """
        INSERT INTO teams (football_data_id, name, country) VALUES %s
        ON CONFLICT (football_data_id) DO UPDATE SET
            name = EXCLUDED.name,
            country = EXCLUDED.country
        RETURNING football_data_id, id
        """,
        rows,
        fetch=True,
    )
    return dict(team_ids)


def save_matches(cursor, matches, team_ids):
    rows = []
    for match in sorted(matches, key=lambda match: match["id"]):
        kickoff_value = match.get("utcDate")
        kickoff = (
            datetime.fromisoformat(kickoff_value.replace("Z", "+00:00")).astimezone(timezone.utc)
            if kickoff_value
            else None
        )
        home_id = match["homeTeam"]["id"]
        away_id = match["awayTeam"]["id"]
        score = (match.get("score") or {}).get("fullTime") or {}
        rows.append((
            match["id"],
            kickoff.date() if kickoff else None,
            kickoff,
            match["status"],
            team_ids[home_id] if home_id is not None else None,
            team_ids[away_id] if away_id is not None else None,
            score.get("home"),
            score.get("away"),
            match.get("lastUpdated"),
        ))

    execute_values(
        cursor,
        """
        INSERT INTO matches (
            football_data_id, date, kickoff_at, status, home_team_id, away_team_id,
            home_score, away_score, football_data_updated_at
        ) VALUES %s
        ON CONFLICT (football_data_id) DO UPDATE SET
            date = EXCLUDED.date,
            kickoff_at = EXCLUDED.kickoff_at,
            status = EXCLUDED.status,
            home_team_id = EXCLUDED.home_team_id,
            away_team_id = EXCLUDED.away_team_id,
            home_score = EXCLUDED.home_score,
            away_score = EXCLUDED.away_score,
            football_data_updated_at = EXCLUDED.football_data_updated_at
        WHERE matches.football_data_updated_at IS NULL
           OR EXCLUDED.football_data_updated_at >= matches.football_data_updated_at
        """,
        rows,
    )


def main():
    parser = argparse.ArgumentParser(description="Sync Premier League teams and matches to PostgreSQL.")
    parser.add_argument("--season", type=int, help="Season start year (defaults to the current season)")
    parser.add_argument("--date-from", type=date.fromisoformat, help="First match date in UTC (inclusive)")
    parser.add_argument("--date-to", type=date.fromisoformat, help="Last match date in UTC (exclusive)")
    args = parser.parse_args()

    if args.date_from and args.date_to and args.date_from >= args.date_to:
        parser.error("--date-from must be before --date-to")

    token = os.getenv("FOOTBALL_DATA_API_KEY", "").strip()
    if not token:
        parser.error("Set FOOTBALL_DATA_API_KEY before running the sync")

    season_filter = {"season": args.season} if args.season is not None else {}
    match_filters = season_filter.copy()
    if args.date_from:
        match_filters["dateFrom"] = args.date_from.isoformat()
    if args.date_to:
        match_filters["dateTo"] = args.date_to.isoformat()

    try:
        teams = fetch_collection("teams", season_filter, token)
        matches = fetch_collection("matches", match_filters, token)
        with closing(get_connection()) as connection:
            with connection, connection.cursor() as cursor:
                team_ids = save_teams(cursor, teams)
                save_matches(cursor, matches, team_ids)
    except (RuntimeError, ValueError, KeyError, TypeError, psycopg2.Error) as error:
        parser.exit(1, f"Sync failed: {error}\n")

    print(f"Premier League sync complete ({len(teams)} teams, {len(matches)} matches received).")


if __name__ == "__main__":
    main()
