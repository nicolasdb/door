VPS_HOST := syntonie
VPS_DIR  := ~/door

# rsync isn't on the Kinoite host (immutable, distrobox isolation) - run it
# inside a distrobox container that has it.
DISTROBOX := dropbox-container
RSYNC     := distrobox-enter $(DISTROBOX) -- rsync

.PHONY: vps-sync vps-deploy vps-logs vps-status

# Push source to the VPS. Excludes docs, git, local venv/build cruft.
# .env DOES sync — make sure your local .env (if any) is the one you want
# live on the VPS before running this, or keep it VPS-only and gitignored.
vps-sync:
	$(RSYNC) -avz --delete \
		--exclude='.git/' \
		--exclude='docs/' \
		--exclude='.venv/' \
		--exclude='node_modules/' \
		--exclude='.env.example' \
		--exclude='*.log' \
		--exclude='.DS_Store' \
		./ $(VPS_HOST):$(VPS_DIR)/

# Sync then rebuild + restart the stack on the VPS. Git metadata is read
# locally (no .git synced to the VPS) and passed in as remote env vars.
vps-deploy: vps-sync
	ssh $(VPS_HOST) '\
		GIT_COMMIT="$(shell git rev-parse --short HEAD)" \
		GIT_COMMIT_MESSAGE="$(shell git log -1 --pretty=%s)" \
		GIT_COMMIT_DATE="$(shell git log -1 --pretty=%cI)" \
		sh -c "cd $(VPS_DIR) && docker compose up -d --build"'

vps-logs:
	ssh $(VPS_HOST) 'cd $(VPS_DIR) && docker compose logs -f'

vps-status:
	ssh $(VPS_HOST) 'cd $(VPS_DIR) && docker compose ps'
