# Run Compose targets from the repository root with .env configured.
DEV_COMPOSE := docker compose --env-file .env -f docker/compose/docker-compose.dev.yml
PROD_COMPOSE := docker compose --env-file .env -f docker/compose/docker-compose.prod.yml

.PHONY: vm-list vm-up vm-down vm-reset dev dev-build dev-stop dev-reset dev-backend-shell dev-db-shell sync sync-matches-in-squad \
	prod prod-build prod-stop prod-db-shell clean

# === LOCAL VIRTUAL MACHINE ===

# List active system VMs. Use after vm-up or vm-down to check their state.
vm-list:
	@virsh -c qemu:///system list

# Create or start the VM, provision it and deploy OffsideStats at offsidestats.test.
vm-up:
	python3 scripts/vm.py up

# Shut down the VM gracefully and keep its disk, containers and database.
vm-down:
	python3 scripts/vm.py down

# Delete the VM and its disk, including the database, after confirmation.
vm-reset:
	python3 scripts/vm.py reset

# === DEVELOPMENT ===

# Start dev in the background. Use this for a normal dev session.
dev:
	$(DEV_COMPOSE) up -d

# Rebuild the application images and start dev in the background. Use after
# changing a Dockerfile, dependencies or the Nginx configuration.
dev-build:
	$(DEV_COMPOSE) up --build -d

# Remove dev containers and the project network. Use to stop dev and keep the database.
dev-stop:
	$(DEV_COMPOSE) down

# Remove dev containers, the project network and the database volume.
# Use when you want to delete all dev database data and initialize it on the next start.
dev-reset:
	$(DEV_COMPOSE) down -v

# Open Bash in a temporary backend container. Use when dev is stopped and port 8000 is free.
dev-backend-shell:
	$(DEV_COMPOSE) run --rm --service-ports backend bash

# Open psql in the dev database container. Use once PostgreSQL accepts connections.
dev-db-shell:
	$(DEV_COMPOSE) exec db sh -c 'exec psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# Import Premier League data. Use once the backend and PostgreSQL are ready
# and FOOTBALL_DATA_API_KEY is set in the backend container.
sync:
	$(DEV_COMPOSE) exec -T backend python -m app.backend.sync_data

# Fill in missing or outdated matchday squad counts after make sync. Use SQUAD_ARGS="--limit 3" for a short test.
sync-matches-in-squad:
	$(DEV_COMPOSE) exec -T backend python -u -m app.backend.sync_matches_in_squad $(SQUAD_ARGS)

# === PRODUCTION ===

# Start prod in the background. Use with an initialized external database volume
# and ports 80 and 8000 free.
prod:
	$(PROD_COMPOSE) up -d

# Rebuild the application images and start prod in the background. Use to deploy changes.
# Requires the same database volume as make prod.
prod-build:
	$(PROD_COMPOSE) up --build -d

# Remove prod containers and the project network. Use to stop prod and keep the external volume.
prod-stop:
	$(PROD_COMPOSE) down

# Open psql in the prod database container. Use once PostgreSQL accepts connections.
prod-db-shell:
	$(PROD_COMPOSE) exec db sh -c 'exec psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# === CLEANUP ===

# Free disk space across the Docker daemon by pruning stopped containers, unused
# networks, dangling images and unused build cache. Keeps volumes and skips the confirmation prompt.
clean:
	docker system prune -f
