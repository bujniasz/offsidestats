# OffsideStats

OffsideStats is a Premier League dashboard backed by FastAPI and PostgreSQL.

## Features (Current State)

- **Premier League dashboard** (`app/frontend/`)
  - League table, six latest results and six upcoming matches for the selected season, with 12-hour kickoff times in `Europe/Warsaw`.
  - [Fixtures](http://localhost/fixtures) opens on the current matchweek. Use the arrows or week dropdown to browse, or pick a Warsaw date range in a single calendar.
  - Click a club in the table or fixtures to see its squad, form, team clean sheets and last/next match. Club and upcoming-status filters are available on Fixtures.
  - [Stats](http://localhost/stats) displays the top five scorers, assisters among imported goal scorers, and clubs by clean sheets, including any ties at fifth place.
  - [About](http://localhost/about) contains sections for the author and project, with a table of contents generated from headings in `app/frontend/public/about.html`.
  - Every page displays the timestamp of the last successful full league import when available.
  - English interface with light and dark themes. The dashboard follows the system theme until a preference is saved.
  - Nginx serves the page at [localhost](http://localhost/) and forwards `/api/` requests to FastAPI.
- **FastAPI backend** (`app/backend/main.py`)
  - REST API endpoints:
    - `/matches` → lists imported matches with matchweek numbers, team names, kickoff times, statuses and scores. Filters `season`, `matchday`, `date` (UTC) and `team_id` can be combined.
    - `/matches/seasons` → lists the starting years of imported match seasons, newest first.
    - `/matches/today` → returns today's matches
    - `/teams` → lists teams and their local IDs
    - `/teams/{team_id}` → returns team details by ID
    - `/teams/{team_id}/players` → returns the current squad by local team ID, with goals and assists from scorer data and matchday squad counts from the optional player sync
    - `/standings` → returns the overall Premier League table, ordered by position. Optional `season` filter defaults to the latest imported standings.
    - `/scorers` → returns the imported season's top scorers. `limit` accepts 1–10 and defaults to 10.
    - `/stats` → returns the three league rankings with ties, using the selected or latest season. Clean sheets are counted from completed matches.
  - Interactive API documentation is available at [localhost:8000/docs](http://localhost:8000/docs).
- **Football data provided by the [Football-Data.org API](https://www.football-data.org/)**
  - `app/backend/sync_data.py` imports Premier League teams, matches, standings, squads and top scorers into PostgreSQL.
  - `app/backend/sync_matches_in_squad.py` fills in matchday squad counts for current squad members, including matches spent on the bench without playing.
- **Database preparation**
  - Complete SQL schema in `app/db/init.sql`
- **Dockerized setup**
  - Separate frontend and backend images, with PostgreSQL as the third service
  - `docker-compose.dev.yml` and `docker-compose.prod.yml` for development and production
- **Makefile** with helper commands

## Getting Started

### Prerequisites
- Python 3.10+
- Docker & Docker Compose
- Make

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

Run PostgreSQL separately and apply `app/db/init.sql` to the database
named by `DB_NAME` before starting the API.

```bash
pip install -r app/backend/requirements.txt
set -a
. ./.env
set +a
uvicorn app.backend.main:application --reload
```

Set `DB_HOST` and `DB_PORT` in your environment if your database uses an address
other than `localhost:5432`. With the same variables exported, run
`python -m app.backend.sync_data` to populate the database.

### Using Docker (recommended)

#### Development

If the previous `offsidestats-dev` backend container still exists, remove it
before starting the renamed backend. The dev database volume is preserved.

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml down --remove-orphans
```

If updating from the previous frontend port 8000 and backend port 8001,
run `make dev-stop` before starting with the new port mappings.

```bash
make dev-build
```

Use `make dev` for a regular start with the existing image. Both commands
start the services in the background.

Development runs as the `offsidestats-dev` Compose project with the
`offsidestats-frontend-dev`, `offsidestats-backend-dev` and `offsidestats-db-dev`
containers. Open [the dashboard](http://localhost/) or [Swagger](http://localhost:8000/docs).
Docker creates the `offsidestats_dev_db_data` volume on first use. PostgreSQL
runs `init.sql` on the empty volume to create the full schema.

If the dev volume was initialized with an older schema, such as a `matches`
table without `season` or `matchday`, or without the `player_matches_in_squad`
table, recreate it to load the updated `init.sql`.
`make dev-reset` deletes all data on the dev database volume.

```bash
make dev-reset
make dev-build
```

Once the backend and PostgreSQL are ready, run `make sync` to import the current
Premier League season, including the overall standings, squads and up to 500
scorers. Repeat it to refresh the data. Runs with `--season` or a date filter
import teams and matches for that selection. Set `--season` to the season's
starting year to import an earlier season available to your API plan.

```bash
make sync
curl -fsS 'http://localhost/api/standings'
curl -fsS 'http://localhost/api/teams/1/players'
curl -fsS 'http://localhost/api/scorers?limit=5'
```

#### Import matchday squad counts

After `make sync`, run the separate player sync. It uses the individual player
match lists to count how many completed Premier League matches each player was
included in the matchday squad, including unused substitutes. The script
processes one player at a time, at up to eight requests per minute, so the first
full run for all 550 current squad members can take roughly 70 minutes.

```bash
make sync-matches-in-squad SQUAD_ARGS="--limit 3"  # Test three players first
make sync-matches-in-squad                       # Import all remaining players
```

Successful counts are saved immediately. You can interrupt the sync with
Ctrl+C and run it again to process the remaining players. A valid empty match
list records zero matches in the squad. After another `make sync`, run
`make sync-matches-in-squad` again. It automatically refreshes counts when a
completed match for a player's current club is newer than their saved sync time.

To import a specific date range in UTC, pass an inclusive start date and an
exclusive end date:

```bash
docker compose --env-file .env -f docker/compose/docker-compose.dev.yml exec -T backend \
  python -m app.backend.sync_data --season 2026 --date-from 2026-11-01 --date-to 2026-12-01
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
curl -fsS 'http://localhost/api/teams'
curl -fsS 'http://localhost/api/matches?team_id=1&date=2026-11-21'
curl -fsS 'http://localhost/api/matches?season=2026&matchday=23'
```

Use `make dev-backend-shell` for a shell in a one-off backend container and
`make dev-stop` to stop development while keeping the database volume.

#### Production-style Compose

This configuration runs the `offsidestats` Compose project with the
`offsidestats-frontend-prod`, `offsidestats-backend-prod` and
`offsidestats-db-prod` containers. Before starting, provision the external
`offsidestats_db_data` volume with a PostgreSQL database initialized from
`app/db/init.sql`. If the previous `offsidestats-prod` backend container still exists, run
`docker compose --env-file .env -f docker/compose/docker-compose.prod.yml down --remove-orphans`
before starting the renamed backend. Cloud deployment and scheduled imports
are planned separately.

```bash
docker compose --env-file .env -f docker/compose/docker-compose.prod.yml up --build -d
```

### Provision and deploy to a local virtual machine with Ansible

Prepare an Ubuntu Server 24.04 VM with network access and SSH key authentication.
Install Ansible on the control machine, then create the local inventory:

```bash
test -e ansible/inventory.ini || cp ansible/inventory.ini.example ansible/inventory.ini
```

Set the VM address, SSH user and private key path in `ansible/inventory.ini`.
The local inventory is excluded from Git.

#### Manage the VM from the laptop

The Make targets use the `qemu:///system` libvirt connection, the `default`
network and the `images` storage pool at `/var/lib/libvirt/images`. Install
Ansible, `virsh`, `virt-install`, `qemu-img`, OpenSSH and `curl` on the laptop.
Set up `.env` as described above. For a fresh VM, keep the Ubuntu 24.04 cloud
image at `~/vm-images/ubuntu-24.04-server-cloudimg-amd64.img` and the public
key next to the private key in the inventory, with a `.pub` suffix.

Run these commands from the repository root:

| Command | Effect |
| --- | --- |
| `make vm-list` | Lists active VMs on the system libvirt connection. |
| `make vm-up` | Creates or starts the VM, runs `site.yml` and checks [offsidestats.test](http://offsidestats.test/). |
| `make vm-down` | Shuts down the VM gracefully and keeps its disk and database. |
| `make vm-reset` | **Deletes the VM and its disk, including all database data**, after you type `offsidestats` to confirm. |

`vm-up` reserves the inventory IP in libvirt DHCP and adds the hostname to
`/etc/hosts` with `sudo` if missing. After a reset, the next `vm-up` builds a
fresh 20 GiB disk, provisions the server and imports the current league data.
The optional player squad sync is separate. A reset also clears the old SSH
host key for the VM IP because the new system generates its own key.

#### Run the playbooks directly

With the VM running, run both playbooks in order:

```bash
ansible-playbook -i ansible/inventory.ini ansible/site.yml
```

The playbook waits up to 120 seconds for SSH and Python, runs `provision.yml`
and then runs `deploy.yml`. For application updates, run only `deploy.yml`.

To check connectivity or provision the server separately:

```bash
ansible -i ansible/inventory.ini offsidestats -m ping
ansible-playbook -i ansible/inventory.ini ansible/provision.yml
```

The provisioning playbook installs Git, Docker Engine and the Docker Compose
plugin on the VM, starts Docker and grants the SSH user Docker access. It can
be run again to ensure the server is configured.

### Deploy OffsideStats to the VM

After provisioning, configure `.env` on the laptop as described above and run
the deployment from the repository root:

```bash
ansible-playbook -i ansible/inventory.ini ansible/deploy.yml
```

The playbook checks out `main` from GitHub into
`/opt/offsidestats`, copies the local `.env` with permissions `0600` and starts
the development Compose stack. Push application changes before deploying.
To test a different branch, pass `-e git_ref=your-branch` to `ansible-playbook`.
The selected branch must publish the frontend on port 80 for the VM checks to pass.

The first deployment imports Premier League data when the standings are empty.
Later runs reuse the VM's database volume. Keep the same database credentials
in `.env` for that volume. To refresh existing data, run the league sync separately.

Open `http://<VM-IP>/` from the laptop using the address in the inventory.
For a local hostname, map that IP to `offsidestats.test` in the laptop's `/etc/hosts`.

## Roadmap
- Schedule the Football-Data.org sync
- Expand API endpoints
- Add authentication & user accounts
- CI/CD pipelines using GitHub Actions
