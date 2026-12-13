# OffsideStats

OffsideStats is a backend service for managing and serving football (soccer) statistics.  
It uses FastAPI and PostgreSQL to serve data from the Premier League.

## Features (Current State)

- **FastAPI backend** (`app/main.py`)
  - REST API endpoints:
    - `/matches` → lists imported matches with team names, kickoff times, statuses and scores. Filters `date` and `team_id` can be combined.
    - `/matches/today` → returns today's matches
    - `/teams` → lists teams and their local IDs
    - `/teams/{team_id}` → returns team details by ID
    - `/teams/{team_id}/players` → returns the current squad by local team ID
    - `/standings` → returns the overall Premier League table for the latest imported season, ordered by position
    - `/scorers` → returns the imported season's top scorers. `limit` accepts 1–10 and defaults to 10.
  - Interactive API documentation is available at [localhost:8000/docs](http://localhost:8000/docs).
- **Football data provided by the [Football-Data.org API](https://www.football-data.org/)**
  - `app/sync_data.py` imports Premier League teams, matches, standings, squads and top scorers into PostgreSQL.
- **Database preparation**
  - Complete SQL schema in `docker/init/init.sql`
- **Dockerized setup**
  - `Dockerfile` for backend
  - `docker-compose.dev.yml` and `docker-compose.prod.yml` for development and production
- **Makefile** with helper commands

## Getting Started

### Prerequisites
- Python 3.10+
- Docker & Docker Compose

### Configuration

```bash
test -e .env || cp .env.example .env
```

Set `DB_PASSWORD` in `.env` and add a `FOOTBALL_DATA_API_KEY` from your
[Football-Data.org account](https://www.football-data.org/client/register).
For an existing PostgreSQL volume, use the credentials already set in that
database. Run commands from the repository root. The Makefile passes `.env`
to Compose with `--env-file .env`.

### Local Development (without Docker)

Run PostgreSQL separately and apply `docker/init/init.sql` to the database
named by `DB_NAME` before starting the API.

```bash
pip install -r requirements.txt
set -a
. ./.env
set +a
uvicorn app.main:application --reload
```

Set `DB_HOST` and `DB_PORT` in your environment if your database uses an address
other than `localhost:5432`. With the same variables exported, run
`python -m app.sync_data` to populate the database.

### Using Docker (recommended)

#### Development

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml up -d --build
```

Development runs as the `offsidestats-dev` Compose project. Docker creates the
`offsidestats_dev_db_data` volume on first use. PostgreSQL runs `init.sql` on
the empty volume to create the full schema.

If the dev volume was initialized with an older schema, reset it before
running the startup command above. This deletes the local dev database.

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml down -v
```

Once PostgreSQL is ready, run `make sync` to import the current Premier League
season, including the overall standings, squads and top ten scorers. Repeat it
to refresh the data. Runs with `--season` or a date filter import teams and
matches for that selection. Set `--season` to the season's starting year to
import an earlier season available to your API plan.

```bash
make sync
curl -fsS 'http://localhost:8000/standings'
curl -fsS 'http://localhost:8000/teams/1/players'
curl -fsS 'http://localhost:8000/scorers?limit=5'
```

To import a specific date range in UTC, pass an inclusive start date and an
exclusive end date:

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml exec -T app \
  python -m app.sync_data --season 2026 --date-from 2026-11-01 --date-to 2026-12-01
```

Use `make dev-db-shell` to inspect imported records:

```sql
SELECT id, name FROM teams WHERE football_data_id IS NOT NULL ORDER BY id;
SELECT date, status, home_score, away_score FROM matches
WHERE football_data_id IS NOT NULL ORDER BY date DESC LIMIT 5;
```

You can also find a team's local `id` through the API and use it to filter
matches where the team played at home or away. Match dates use UTC.

```bash
curl -fsS 'http://localhost:8000/teams'
curl -fsS 'http://localhost:8000/matches?team_id=1&date=2026-11-21'
```

Use `make dev-stop` to stop development while keeping the database volume.

If the older dev containers are still present, stop and remove them before the
first start under the new project name. This keeps the old database volume.

```bash
docker stop offsidestats-dev offsidestats-db-dev
docker rm offsidestats-dev offsidestats-db-dev
```

#### Production-style Compose

This configuration runs the `offsidestats` Compose project against the
external volume `offsidestats_db_data`. Before starting, provision the volume
with an initialized PostgreSQL database that contains the application schema.
Cloud deployment and scheduled imports are planned separately.

```bash
docker compose --env-file .env -f docker/compose/docker-compose.prod.yml up --build -d
```

## Roadmap
- Web page for Premier League fixtures, results and standings
- Schedule the Football-Data.org sync
- Expand API endpoints
- Add authentication & user accounts
- CI/CD pipelines using GitHub Actions
