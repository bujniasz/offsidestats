DEV_COMPOSE := docker compose --env-file .env -f docker/compose/docker-compose.dev.yml
PROD_COMPOSE := docker compose --env-file .env -f docker/compose/docker-compose.prod.yml

# === DEVELOPMENT ===
dev:
	$(DEV_COMPOSE) up

dev-build:
	$(DEV_COMPOSE) up --build

dev-stop:
	$(DEV_COMPOSE) down

dev-app-shell:
	$(DEV_COMPOSE) run --rm --service-ports app bash

dev-db-shell: #use after make dev
	$(DEV_COMPOSE) exec db sh -c 'exec psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

sync:
	$(DEV_COMPOSE) exec -T app python -m app.sync_data

# === PRODUCTION ===
prod:
	$(PROD_COMPOSE) up -d

prod-build:
	$(PROD_COMPOSE) up --build -d

prod-stop:
	$(PROD_COMPOSE) down

prod-db-shell: #use after make prod
	$(PROD_COMPOSE) exec db sh -c 'exec psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# === CLEANUP ===
clean:
	docker system prune -f

# === INFO ===
ps:
	docker ps

images:
	docker images
