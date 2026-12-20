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

from app.backend.db import get_connection


COMPETITION_URL = "https://api.football-data.org/v4/competitions/PL"


def fetch_json(url, token):
    request = Request(url, headers={"Accept": "application/json"})
    request.add_unredirected_header("X-Auth-Token", token)
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def fetch_payload(resource, filters, token):
    url = f"{COMPETITION_URL}/{resource}"
    if filters:
        url = f"{url}?{urlencode(filters)}"

    try:
        payload = fetch_json(url, token)
    except HTTPError as error:
        raise RuntimeError(f"Football-Data.org {resource} returned HTTP {error.code}") from error
    except (TimeoutError, URLError) as error:
        raise RuntimeError(f"Could not fetch {resource} from Football-Data.org: {error}") from error

    if not isinstance(payload, dict) or not isinstance(payload.get(resource), list):
        raise ValueError(f"Football-Data.org response did not contain a {resource} list")
    return payload


def fetch_collection(resource, filters, token):
    return fetch_payload(resource, filters, token)[resource]


def fetch_standings(token):
    payload = fetch_payload("standings", {}, token)
    table = next((entry["table"] for entry in payload["standings"] if entry["type"] == "TOTAL"), None)
    if not isinstance(table, list) or not table:
        raise ValueError("Football-Data.org response did not contain the overall standings")
    season = date.fromisoformat(payload["season"]["startDate"]).year
    return season, table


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
            date.fromisoformat(match["season"]["startDate"]).year,
            match.get("matchday"),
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
            football_data_id, season, matchday, date, kickoff_at, status, home_team_id, away_team_id,
            home_score, away_score, football_data_updated_at
        ) VALUES %s
        ON CONFLICT (football_data_id) DO UPDATE SET
            season = EXCLUDED.season,
            matchday = EXCLUDED.matchday,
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


def save_standings(cursor, season, standings, team_ids, synced_at):
    provider_ids = {row["team"]["id"] for row in standings}
    if provider_ids != team_ids.keys() or len(standings) != len(team_ids):
        raise ValueError("Premier League standings do not match the season's team list")

    rows = [
        (
            season,
            team_ids[row["team"]["id"]],
            row["position"],
            row["playedGames"],
            row["won"],
            row["draw"],
            row["lost"],
            row["goalsFor"],
            row["goalsAgainst"],
            row["goalDifference"],
            row["points"],
            synced_at,
        )
        for row in standings
    ]
    execute_values(
        cursor,
        """
        INSERT INTO standings (
            season, team_id, position, played, won, drawn, lost,
            goals_for, goals_against, goal_difference, points, synced_at
        ) VALUES %s
        ON CONFLICT (season, team_id) DO UPDATE SET
            position = EXCLUDED.position,
            played = EXCLUDED.played,
            won = EXCLUDED.won,
            drawn = EXCLUDED.drawn,
            lost = EXCLUDED.lost,
            goals_for = EXCLUDED.goals_for,
            goals_against = EXCLUDED.goals_against,
            goal_difference = EXCLUDED.goal_difference,
            points = EXCLUDED.points,
            synced_at = EXCLUDED.synced_at
        WHERE EXCLUDED.synced_at >= standings.synced_at
        """,
        rows,
    )


def save_players(cursor, teams, scorers, team_ids):
    players = {}
    for team in teams:
        team_id = team_ids[team["id"]]
        squad = team.get("squad")
        if not isinstance(squad, list) or not squad:
            raise ValueError(f"Football-Data.org response did not contain a squad for {team['name']}")
        for player in squad:
            player_id = player["id"]
            if player_id in players:
                raise ValueError(f"Football-Data.org returned player {player_id} more than once in the squads")
            players[player_id] = (player_id, player["name"], player.get("position"), team_id)

    # A scorer can still be ranked after leaving the current Premier League squads.
    for scorer in scorers:
        player = scorer["player"]
        player_id = player["id"]
        players.setdefault(player_id, (player_id, player["name"], player.get("position"), None))

    rows = execute_values(
        cursor,
        """
        INSERT INTO players (football_data_id, name, position, team_id) VALUES %s
        ON CONFLICT (football_data_id) DO UPDATE SET
            name = EXCLUDED.name,
            position = EXCLUDED.position,
            team_id = EXCLUDED.team_id
        RETURNING football_data_id, id
        """,
        [players[player_id] for player_id in sorted(players)],
        fetch=True,
    )
    cursor.execute(
        """
        UPDATE players SET team_id = NULL
        WHERE football_data_id IS NOT NULL AND team_id IS NOT NULL
          AND NOT (football_data_id = ANY(%s))
        """,
        (list(players),),
    )
    return dict(rows)


def save_scorers(cursor, season, scorers, player_ids, team_ids):
    rows = []
    for position, scorer in enumerate(scorers, start=1):
        team = scorer.get("team") or {}
        rows.append((
            season,
            player_ids[scorer["player"]["id"]],
            team_ids.get(team.get("id")),
            team.get("name"),
            position,
            scorer["goals"],
            scorer.get("assists"),
            scorer.get("playedMatches"),
        ))

    cursor.execute("DELETE FROM scorers WHERE season = %s", (season,))
    execute_values(
        cursor,
        """
        INSERT INTO scorers (season, player_id, team_id, team_name, position, goals, assists, played_matches)
        VALUES %s
        """,
        rows,
    )


def main():
    parser = argparse.ArgumentParser(description="Sync Premier League matches, standings, squads and scorers to PostgreSQL.")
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
        tables_requested_at = datetime.now(timezone.utc)
        standings_data = fetch_standings(token) if not match_filters else None
        if standings_data is not None:
            season, standings = standings_data
            scorer_payload = fetch_payload("scorers", {"limit": 500}, token)
            if date.fromisoformat(scorer_payload["season"]["startDate"]).year != season:
                raise ValueError("Football-Data.org returned standings and scorers for different seasons")
            scorers = scorer_payload["scorers"]
        with closing(get_connection()) as connection:
            with connection, connection.cursor() as cursor:
                team_ids = save_teams(cursor, teams)
                save_matches(cursor, matches, team_ids)
                if standings_data is not None:
                    cursor.execute("SELECT season, synced_at FROM standings ORDER BY season DESC, synced_at DESC LIMIT 1")
                    latest = cursor.fetchone()
                    if latest is None or latest <= (season, tables_requested_at):
                        save_standings(cursor, season, standings, team_ids, tables_requested_at)
                        player_ids = save_players(cursor, teams, scorers, team_ids)
                        save_scorers(cursor, season, scorers, player_ids, team_ids)
    except (RuntimeError, ValueError, KeyError, TypeError, psycopg2.Error) as error:
        parser.exit(1, f"Sync failed: {error}\n")

    print(f"Premier League sync complete ({len(teams)} teams, {len(matches)} matches received).")
    if standings_data is not None:
        print(f"Premier League season {season}: {len(standings)} standings rows and {len(scorers)} scorers received.")


if __name__ == "__main__":
    main()
