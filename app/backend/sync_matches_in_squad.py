import argparse
import os
import time
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

import psycopg2

from app.backend.db import get_connection
from app.backend.sync_data import fetch_json


PERSON_URL = "https://api.football-data.org/v4/persons"
REQUEST_INTERVAL = 7.5  # Eight requests per minute, with room for other calls.
MAX_ATTEMPTS = 3


def get_pending_players(connection):
    with connection, connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_lock(hashtext('offsidestats.sync_matches_in_squad'))")
        if not cursor.fetchone()[0]:
            raise RuntimeError("Another matches-in-squad sync is already running")

        cursor.execute("SELECT MAX(season) FROM standings")
        season = cursor.fetchone()[0]
        if season is None:
            raise RuntimeError("Run make sync first to import the current Premier League season")

        cursor.execute("SELECT MIN(date), MAX(date) FROM matches WHERE season = %s", (season,))
        date_from, last_date = cursor.fetchone()
        if date_from is None or last_date is None:
            raise RuntimeError("The imported season has no match dates")

        cursor.execute(
            """
            SELECT player.id, player.football_data_id, player.name
            FROM players AS player
            LEFT JOIN player_matches_in_squad AS saved ON saved.player_id = player.id AND saved.season = %s
            WHERE player.team_id IS NOT NULL AND player.football_data_id IS NOT NULL
              AND (
                  saved.player_id IS NULL
                  OR EXISTS (
                      SELECT 1 FROM matches AS finished_match
                      WHERE finished_match.season = saved.season
                        AND finished_match.status = 'FINISHED'
                        AND player.team_id IN (finished_match.home_team_id, finished_match.away_team_id)
                        AND COALESCE(
                            finished_match.football_data_updated_at,
                            finished_match.kickoff_at + INTERVAL '2 hours',
                            (finished_match.date + 1)::TIMESTAMP AT TIME ZONE 'UTC'
                        ) > saved.synced_at
                  )
              )
            ORDER BY player.id
            """,
            (season,),
        )
        return season, date_from, last_date + timedelta(days=1), cursor.fetchall()


def fetch_with_retries(url, token):
    for attempt in range(1, MAX_ATTEMPTS + 1):
        time.sleep(REQUEST_INTERVAL)
        try:
            return fetch_json(url, token)
        except HTTPError as error:
            if attempt == MAX_ATTEMPTS or error.code not in (429, 500, 502, 503, 504):
                raise
            print(f"HTTP {error.code}; retrying request ({attempt}/{MAX_ATTEMPTS - 1})", flush=True)
            if error.code == 429:
                retry_after = error.headers.get("Retry-After", "")
                delay = int(retry_after) if retry_after.isdigit() else 60
                time.sleep(max(delay, 60))
        except (TimeoutError, URLError):
            if attempt == MAX_ATTEMPTS:
                raise
            print(f"Connection failed; retrying request ({attempt}/{MAX_ATTEMPTS - 1})", flush=True)


def fetch_matches_in_squad(player_id, season, date_from, date_to, token):
    filters = urlencode({
        "competitions": "PL",
        "dateFrom": date_from.isoformat(),
        "dateTo": date_to.isoformat(),
        "limit": 100,
    })
    payload = fetch_with_retries(f"{PERSON_URL}/{player_id}/matches?{filters}", token)
    matches = payload["matches"]
    if not isinstance(matches, list) or payload["resultSet"]["count"] != len(matches):
        raise ValueError("The provider returned an incomplete match list")
    if payload["person"]["id"] != player_id:
        raise ValueError("The provider returned a different player")

    finished_ids = set()
    for match in matches:
        match_season = date.fromisoformat(match["season"]["startDate"]).year
        if match["competition"]["code"] != "PL" or match_season != season:
            raise ValueError("The provider returned a match outside the requested Premier League season")
        if match["status"] == "FINISHED":
            finished_ids.add(match["id"])
    return len(finished_ids)


def save_matches_in_squad(connection, player_id, season, matches_in_squad, synced_at):
    with connection, connection.cursor() as cursor:
        cursor.execute(
            """
            INSERT INTO player_matches_in_squad (season, player_id, matches_in_squad, synced_at)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (season, player_id) DO UPDATE SET
                matches_in_squad = EXCLUDED.matches_in_squad,
                synced_at = EXCLUDED.synced_at
            WHERE EXCLUDED.synced_at >= player_matches_in_squad.synced_at
            """,
            (season, player_id, matches_in_squad, synced_at),
        )


def main():
    parser = argparse.ArgumentParser(description="Fill and refresh Premier League matchday squad counts.")
    parser.add_argument("--limit", type=int, help="Process at most this many players")
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")

    token = os.getenv("FOOTBALL_DATA_API_KEY", "").strip()
    if not token:
        parser.error("Set FOOTBALL_DATA_API_KEY before running the sync")

    failures = 0
    imported = 0
    try:
        with closing(get_connection()) as connection:
            season, date_from, date_to, pending = get_pending_players(connection)
            players = pending[:args.limit]
            total = len(players)
            print(f"Season {season}: {len(pending)} players to sync; processing {total}.", flush=True)

            for index, (player_id, football_data_id, name) in enumerate(players, start=1):
                requested_at = datetime.now(timezone.utc)
                try:
                    count = fetch_matches_in_squad(football_data_id, season, date_from, date_to, token)
                except HTTPError as error:
                    if error.code in (401, 403, 429):
                        raise
                    print(f"[{index}/{total}] {name}: HTTP {error.code}, skipped", flush=True)
                    failures += 1
                    continue
                except (KeyError, TypeError, ValueError) as error:
                    print(f"[{index}/{total}] {name}: {error}, skipped", flush=True)
                    failures += 1
                    continue

                save_matches_in_squad(connection, player_id, season, count, requested_at)
                imported += 1
                print(f"[{index}/{total}] {name}: {count} {'match' if count == 1 else 'matches'} in squad", flush=True)
    except KeyboardInterrupt:
        parser.exit(130, f"Sync interrupted. Saved {imported} players; run it again to resume.\n")
    except (RuntimeError, TimeoutError, URLError, psycopg2.Error) as error:
        parser.exit(1, f"Sync failed: {error}. Saved {imported} players; run it again to resume.\n")

    if failures:
        parser.exit(1, f"Saved {imported} players; {failures} failed and can be retried.\n")
    print(f"Matches-in-squad sync complete. Saved {imported} players.", flush=True)


if __name__ == "__main__":
    main()
