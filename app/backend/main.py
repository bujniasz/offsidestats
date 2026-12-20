import datetime as dt
from contextlib import closing

from fastapi import FastAPI, HTTPException, Query
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel

from app.backend.db import get_connection

application = FastAPI(title="Offside Stats API")


class Team(BaseModel):
    id: int
    name: str
    country: str | None


class Player(BaseModel):
    id: int
    name: str
    position: str | None
    team_id: int
    matches_in_squad: int | None
    goals: int | None
    assists: int | None


class Scorer(BaseModel):
    season: int
    position: int
    player_id: int
    player_name: str
    team_id: int | None
    team_name: str | None
    goals: int
    assists: int | None
    played_matches: int | None


class Match(BaseModel):
    id: int
    date: dt.date | None
    home_team_id: int | None
    away_team_id: int | None
    home_score: int | None
    away_score: int | None


class MatchDetail(Match):
    season: int | None
    matchday: int | None
    kickoff_at: dt.datetime | None
    status: str | None
    home_team_name: str | None
    away_team_name: str | None


class Standing(BaseModel):
    season: int
    position: int
    team_id: int
    team_name: str
    played: int
    won: int
    drawn: int
    lost: int
    goals_for: int
    goals_against: int
    goal_difference: int
    points: int
    synced_at: dt.datetime


class RankedScorer(Scorer):
    rank: int


class TeamCleanSheets(BaseModel):
    rank: int
    team_id: int
    team_name: str
    clean_sheets: int


class LeagueStats(BaseModel):
    season: int | None
    last_synced_at: dt.datetime | None
    top_scorers: list[RankedScorer]
    top_assists: list[RankedScorer]
    team_clean_sheets: list[TeamCleanSheets]


def read_matches(match_date=None, team_id=None, *, season=None, matchday=None, today_only=False):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT match.id, match.season, match.matchday, match.date, match.kickoff_at, match.status,
                   match.home_team_id, home.name AS home_team_name,
                   match.away_team_id, away.name AS away_team_name,
                   match.home_score, match.away_score
            FROM matches AS match
            LEFT JOIN teams AS home ON home.id = match.home_team_id
            LEFT JOIN teams AS away ON away.id = match.away_team_id
            WHERE (%(match_date)s IS NULL OR match.date = %(match_date)s)
              AND (%(team_id)s IS NULL OR %(team_id)s IN (match.home_team_id, match.away_team_id))
              AND (%(season)s IS NULL OR match.season = %(season)s)
              AND (%(matchday)s IS NULL OR match.matchday = %(matchday)s)
              AND (NOT %(today_only)s OR match.date = CURRENT_DATE)
            ORDER BY match.date, match.kickoff_at, match.id
            """,
            {
                "match_date": match_date, "team_id": team_id, "season": season,
                "matchday": matchday, "today_only": today_only,
            },
        )
        return cur.fetchall()


@application.get("/matches", response_model=list[MatchDetail])
def get_matches(
    match_date: dt.date | None = Query(None, alias="date", description="Match date in UTC"),
    team_id: int | None = Query(None, ge=1, description="Local ID of the home or away team"),
    season: int | None = Query(None, ge=1, le=9999, description="Season start year"),
    matchday: int | None = Query(None, ge=1, description="Matchweek number within the season"),
):
    return read_matches(match_date, team_id, season=season, matchday=matchday)


@application.get("/matches/seasons", response_model=list[int])
def get_match_seasons():
    with closing(get_connection()) as conn, conn.cursor() as cur:
        cur.execute("SELECT DISTINCT season FROM matches WHERE season IS NOT NULL ORDER BY season DESC")
        return [season for (season,) in cur.fetchall()]


@application.get("/matches/today", response_model=list[Match])
def get_today_matches():
    return read_matches(today_only=True)


@application.get("/teams", response_model=list[Team])
def get_teams():
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SELECT id, name, country FROM teams ORDER BY name, id")
        return cur.fetchall()


@application.get("/standings", response_model=list[Standing])
def get_standings(season: int | None = Query(None, ge=1, le=9999, description="Season start year")):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT s.season, s.position, s.team_id, t.name AS team_name,
                   s.played, s.won, s.drawn, s.lost, s.goals_for, s.goals_against,
                   s.goal_difference, s.points, s.synced_at
            FROM standings AS s
            JOIN teams AS t ON t.id = s.team_id
            WHERE s.season = COALESCE(%s, (SELECT MAX(season) FROM standings))
            ORDER BY s.position, s.team_id
            """,
            (season,),
        )
        return cur.fetchall()


def read_scorers(cursor, season=None, limit=None):
    cursor.execute(
        """
        SELECT s.season, s.position, s.player_id, p.name AS player_name,
               s.team_id, s.team_name, s.goals, s.assists, s.played_matches
        FROM scorers AS s
        JOIN players AS p ON p.id = s.player_id
        WHERE s.season = COALESCE(%s, (SELECT MAX(season) FROM standings))
        ORDER BY s.position
        LIMIT %s
        """,
        (season, limit),
    )
    return cursor.fetchall()


@application.get("/scorers", response_model=list[Scorer])
def get_scorers(limit: int = Query(10, ge=1, le=10)):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        return read_scorers(cur, limit=limit)


def top_with_ties(rows, field):
    ordered = sorted((row for row in rows if row[field] is not None), key=lambda row: row[field], reverse=True)
    ranked = []
    for index, row in enumerate(ordered, start=1):
        rank = ranked[-1]["rank"] if ranked and row[field] == ranked[-1][field] else index
        if rank > 5:
            break
        ranked.append(dict(row, rank=rank))
    return ranked


@application.get("/stats", response_model=LeagueStats)
def get_league_stats(season: int | None = Query(None, ge=1, le=9999, description="Season start year")):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        conn.set_session(isolation_level="REPEATABLE READ", readonly=True)
        if season is None:
            cur.execute("SELECT COALESCE(MAX(season), (SELECT MAX(season) FROM standings)) AS season FROM matches")
            season = cur.fetchone()["season"]

        scorers = read_scorers(cur, season=season)
        cur.execute(
            """
            WITH completed AS (
                SELECT home_team_id, away_team_id, home_score, away_score
                FROM matches
                WHERE season = %s AND status = 'FINISHED'
                  AND home_score IS NOT NULL AND away_score IS NOT NULL
            ), team_results AS (
                SELECT home_team_id AS team_id, away_score AS conceded FROM completed
                UNION ALL
                SELECT away_team_id AS team_id, home_score AS conceded FROM completed
            )
            SELECT t.id AS team_id, t.name AS team_name,
                   COUNT(*) FILTER (WHERE team_results.conceded = 0) AS clean_sheets
            FROM team_results
            JOIN teams AS t ON t.id = team_results.team_id
            GROUP BY t.id, t.name
            ORDER BY t.name, t.id
            """,
            (season,),
        )
        clean_sheets = cur.fetchall()
        cur.execute("SELECT MAX(synced_at) AS last_synced_at FROM standings WHERE season = %s", (season,))
        last_synced_at = cur.fetchone()["last_synced_at"]

    return {
        "season": season,
        "last_synced_at": last_synced_at,
        "top_scorers": top_with_ties([row for row in scorers if row["goals"] > 0], "goals"),
        "top_assists": top_with_ties([row for row in scorers if (row["assists"] or 0) > 0], "assists"),
        "team_clean_sheets": top_with_ties(clean_sheets, "clean_sheets"),
    }


@application.get("/teams/{team_id}", response_model=Team)
def get_team_by_id(team_id: int):
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("SELECT id, name, country FROM teams WHERE id = %s", (team_id,))
    row = cur.fetchone()
    cur.close()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Team not found")

    return {
        "id": row[0],
        "name": row[1],
        "country": row[2],
    }


@application.get("/teams/{team_id}/players", response_model=list[Player])
def get_team_players(team_id: int):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT player.id, player.name, player.position, team.id AS team_id,
                   player_matches.matches_in_squad,
                   scorer.goals, scorer.assists
            FROM teams AS team
            LEFT JOIN players AS player ON player.team_id = team.id
            LEFT JOIN scorers AS scorer ON scorer.player_id = player.id
              AND scorer.season = (SELECT MAX(season) FROM standings)
            LEFT JOIN player_matches_in_squad AS player_matches ON player_matches.player_id = player.id
              AND player_matches.season = (SELECT MAX(season) FROM standings)
            WHERE team.id = %s
            ORDER BY player.name, player.id
            """,
            (team_id,),
        )
        rows = cur.fetchall()

    if not rows:
        raise HTTPException(status_code=404, detail="Team not found")
    return [row for row in rows if row["id"] is not None]
