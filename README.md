# OffsideStats

OffsideStats is a backend service for managing and serving football (soccer) statistics.  
It uses FastAPI and PostgreSQL to serve data from the Premier League.

## Features (Current State)

- **FastAPI backend** (`app/main.py`)
  - REST API endpoints:
    - `/players/top` → lists player records stored in PostgreSQL
    - `/matches` → lists imported matches with team names, kickoff times, statuses and scores. Filters `date` and `team_id` can be combined.
    - `/matches/today` → returns today's matches
    - `/teams` → lists teams and their local IDs
    - `/teams/{team_id}` → returns team details by ID
- **Football data provided by the [Football-Data.org API](https://www.football-data.org/)**
  - `app/sync_data.py` imports Premier League teams and matches into PostgreSQL.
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

```bash
pip install -r requirements.txt
set -a
. ./.env
set +a
uvicorn app.main:application --reload
```

Set `DB_HOST` and `DB_PORT` in your environment if your database uses an address
other than `localhost:5432`.

### Using Docker (recommended)

#### Development

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml up -d --build
```

Development runs as the `offsidestats-dev` Compose project. Docker creates the
`offsidestats_dev_db_data` volume on first use. PostgreSQL runs `init.sql` on
the empty volume to create the full schema.

Once PostgreSQL is ready, run `make sync` to import the current Premier League
season. Repeat it to refresh scores, statuses, and kickoff times. PostgreSQL
matches each imported team and match by the provider ID. Set `--season` to the
season's starting year to import an earlier season available to your API plan.

If the dev volume was initialized with the older schema, reset it once before
the first sync. This deletes the local dev database. Then repeat the startup
command above and import the data again with `make sync`.

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml down -v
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
curl -fsS 'http://localhost:8000/matches?team_id=1'
curl -fsS 'http://localhost:8000/matches?date=2026-11-21'
```

If the older dev containers are still present, stop and remove them before the
first start under the new project name. This keeps the old database volume.

```bash
docker stop offsidestats-dev offsidestats-db-dev
docker rm offsidestats-dev offsidestats-db-dev
```

#### Production

```bash
docker compose --env-file .env -f docker/compose/docker-compose.prod.yml up --build -d
```

Production runs as the `offsidestats` Compose project and uses the existing
external volume `offsidestats_db_data`. That volume must already contain an
initialized PostgreSQL database with the application schema.

## Roadmap
- Schedule the Football-Data.org sync
- Expand API endpoints
- Add authentication & user accounts
- CI/CD pipelines using GitHub Actions
- API documentation with OpenAPI/Swagger
