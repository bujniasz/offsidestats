import datetime as dt
from contextlib import closing

from fastapi import FastAPI, HTTPException, Query
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel

from app.db import get_connection

application = FastAPI(title="Offside Stats API")


class Team(BaseModel):
    id: int
    name: str
    country: str | None


class Match(BaseModel):
    id: int
    date: dt.date | None
    home_team_id: int | None
    away_team_id: int | None
    home_score: int | None
    away_score: int | None


class MatchDetail(Match):
    kickoff_at: dt.datetime | None
    status: str | None
    home_team_name: str | None
    away_team_name: str | None


@application.get("/players/top")
def get_top_players(limit: int = 5):
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("SELECT id, name, position, team_id FROM players ORDER BY id LIMIT %s", (limit,))
    rows = cur.fetchall()
    cur.close()
    conn.close()

    players = [
        {"id": row[0], "name": row[1], "position": row[2], "team_id": row[3]}
        for row in rows
    ]
    return players

def read_matches(match_date=None, team_id=None, *, today_only=False):
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            SELECT match.id, match.date, match.kickoff_at, match.status,
                   match.home_team_id, home.name AS home_team_name,
                   match.away_team_id, away.name AS away_team_name,
                   match.home_score, match.away_score
            FROM matches AS match
            LEFT JOIN teams AS home ON home.id = match.home_team_id
            LEFT JOIN teams AS away ON away.id = match.away_team_id
            WHERE (%(match_date)s IS NULL OR match.date = %(match_date)s)
              AND (%(team_id)s IS NULL OR %(team_id)s IN (match.home_team_id, match.away_team_id))
              AND (NOT %(today_only)s OR match.date = CURRENT_DATE)
            ORDER BY match.date, match.kickoff_at, match.id
            """,
            {"match_date": match_date, "team_id": team_id, "today_only": today_only},
        )
        return cur.fetchall()


@application.get("/matches", response_model=list[MatchDetail])
def get_matches(
    match_date: dt.date | None = Query(None, alias="date", description="Match date in UTC"),
    team_id: int | None = Query(None, ge=1, description="Local ID of the home or away team"),
):
    return read_matches(match_date, team_id)


@application.get("/matches/today", response_model=list[Match])
def get_today_matches():
    return read_matches(today_only=True)


@application.get("/teams", response_model=list[Team])
def get_teams():
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SELECT id, name, country FROM teams ORDER BY name, id")
        return cur.fetchall()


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
