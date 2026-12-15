SHELL := /bin/bash

PROJECT_NAME := Churn Retention AI Agents
CONFIG := config/churn_model.yml
N_CUSTOMERS ?= 10000

API_HOST ?= 127.0.0.1
API_PORT ?= 8000
APP_HOST ?= 127.0.0.1
APP_PORT ?= 5173
MLFLOW_HOST ?= 127.0.0.1
MLFLOW_PORT ?= 5050
# Project-local MLflow store, never shared with other projects.
MLFLOW_DIR := $(CURDIR)/mlruns

PYTHON := .venv/bin/python
VITE := app/node_modules/.bin/vite
POETRY := poetry
LOG_DIR := logs
PID_DIR := .run
API_LOG := $(LOG_DIR)/api.log
APP_LOG := $(LOG_DIR)/app.log
MLFLOW_LOG := $(LOG_DIR)/mlflow_ui.log
API_PID := $(PID_DIR)/api.pid
APP_PID := $(PID_DIR)/app.pid
MLFLOW_PID := $(PID_DIR)/mlflow.pid

.DEFAULT_GOAL := help

.PHONY: help setup install postgres postgres-stop status data-status \
	build-data drift train queue recommendations pipeline \
	api api-stop api-restart app app-stop app-restart mlflow mlflow-stop mlflow-restart \
	start stop restart logs test eval-agentic check-agents-live lint format clean-logs

help:
	@echo ""
	@echo "$(PROJECT_NAME) - commandes disponibles"
	@echo "=============================================================="
	@echo ""
	@echo "DEMARRAGE RAPIDE"
	@echo "  make start             Tout lancer : PostgreSQL + API + interface"
	@echo "                         (l'API et l'interface sont toujours relancees,"
	@echo "                          pour charger le dernier code et le .env)"
	@echo "  make stop              Tout arreter : API + interface + MLflow + PostgreSQL"
	@echo "  make restart           Tout arreter puis tout relancer"
	@echo "  make status            Voir ce qui tourne"
	@echo ""
	@echo "SERVICE PAR SERVICE"
	@echo "  make postgres          Lancer PostgreSQL (Docker)      make postgres-stop"
	@echo "  make api               Lancer l'API                    make api-stop     make api-restart"
	@echo "  make app               Lancer l'interface web          make app-stop     make app-restart"
	@echo "  make mlflow            Lancer MLflow                   make mlflow-stop  make mlflow-restart"
	@echo "  make logs              Suivre les journaux API + interface (Ctrl+C pour quitter)"
	@echo ""
	@echo "INSTALLATION (une seule fois)"
	@echo "  make setup             Installer les dependances Python (Poetry)"
	@echo ""
	@echo "DONNEES ET MODELE (rarement)"
	@echo "  make pipeline          Tout regenerer : donnees -> drift -> modele -> file -> recommandations"
	@echo "  make build-data        Generer/recharger les donnees (N_CUSTOMERS=$(N_CUSTOMERS))"
	@echo "  make drift             Generer le tableau de bord de derive"
	@echo "  make train             Entrainer le modele churn CatBoost"
	@echo "  make queue             Construire la file de retention"
	@echo "  make recommendations   Generer les recommandations de retention"
	@echo "  make data-status       Compter les lignes des fichiers generes"
	@echo ""
	@echo "VERIFICATIONS"
	@echo "  make test              Lancer les tests (sans Claude)"
	@echo "  make eval-agentic      Evaluer le RAG et le modele churn (sans Claude)"
	@echo "  make check-agents-live Rejouer 3 questions avec les vrais agents (cle Claude, quelques centimes)"
	@echo "  make lint              Verifier le code (Ruff)"
	@echo "  make format            Formater le code (Ruff)"
	@echo ""
	@echo "ADRESSES"
	@echo "  Interface: http://$(APP_HOST):$(APP_PORT)"
	@echo "  API:       http://$(API_HOST):$(API_PORT)"
	@echo "  MLflow:    http://$(MLFLOW_HOST):$(MLFLOW_PORT)"
	@echo ""

# Stop a service of THIS project: the process in its PID file, plus whatever of this project still
# listens on its port (a stale PID file never leaves an old API running). $(1)=label $(2)=pid file $(3)=port
define stop_service
	@pids="$$(cat $(2) 2>/dev/null) $$(lsof -tiTCP:$(3) -sTCP:LISTEN 2>/dev/null)"; stopped=0; \
	for pid in $$pids; do \
		if kill -0 $$pid 2>/dev/null && lsof -a -p $$pid -d cwd -Fn 2>/dev/null | grep -q "^n$(CURDIR)"; then \
			kill $$pid; stopped=1; \
		fi; \
	done; \
	rm -f $(2); \
	for i in 1 2 3 4 5 6 7 8 9 10; do lsof -tiTCP:$(3) -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done; \
	if [ $$stopped = 1 ]; then echo "$(1) arrete(e)"; else echo "$(1) n'etait pas lance(e)"; fi
endef

setup: install

install:
	$(POETRY) install

postgres:
	docker compose up -d postgres

postgres-stop:
	docker compose stop postgres

build-data: postgres
	$(POETRY) run churn-retention-ai-agents-build-data --reset --n-customers $(N_CUSTOMERS)

drift:
	$(POETRY) run churn-retention-ai-agents-drift-dashboard --config $(CONFIG)

train:
	$(POETRY) run churn-retention-ai-agents-train-churn --config $(CONFIG)

queue:
	$(POETRY) run churn-retention-ai-agents-build-retention-queue --config $(CONFIG)

recommendations:
	$(POETRY) run churn-retention-ai-agents-build-retention-recommendations --config $(CONFIG)

pipeline: build-data drift train queue recommendations

api:
	@mkdir -p $(LOG_DIR) $(PID_DIR)
	@if [ -f "$(API_PID)" ] && kill -0 "$$(cat $(API_PID))" 2>/dev/null; then \
		echo "API deja lancee: http://$(API_HOST):$(API_PORT) (make api-restart pour la relancer)"; \
	elif lsof -nP -iTCP:$(API_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		pid=$$(lsof -tiTCP:$(API_PORT) -sTCP:LISTEN | head -1); \
		echo "Le port $(API_PORT) est deja pris par le processus $$pid ($$(ps -o comm= -p $$pid))."; \
		echo "Lancez 'make stop', ou arretez-le (kill $$pid), puis relancez."; \
		exit 1; \
	else \
		echo "Lancement API: http://$(API_HOST):$(API_PORT)"; \
		CHURN_RETENTION_AI_AGENTS_API_HOST=$(API_HOST) CHURN_RETENTION_AI_AGENTS_API_PORT=$(API_PORT) \
		CHURN_RETENTION_AI_AGENTS_CORS_ORIGINS=http://$(APP_HOST):$(APP_PORT),http://localhost:$(APP_PORT) \
			$(POETRY) run churn-retention-ai-agents-api > "$(API_LOG)" 2>&1 & \
		echo $$! > "$(API_PID)"; \
		sleep 2; \
		echo "Logs: $(API_LOG)"; \
	fi

api-stop:
	$(call stop_service,API,$(API_PID),$(API_PORT))

api-restart: api-stop api

app:
	@mkdir -p $(LOG_DIR) $(PID_DIR)
	@if [ ! -x "$(VITE)" ]; then echo "Installation des dependances frontend..."; npm --prefix app install --no-audit --no-fund; fi
	@if [ -f "$(APP_PID)" ] && kill -0 "$$(cat $(APP_PID))" 2>/dev/null; then \
		echo "Interface deja lancee: http://$(APP_HOST):$(APP_PORT)"; \
	elif lsof -nP -iTCP:$(APP_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		echo "Le port $(APP_PORT) est deja pris par le processus $$(lsof -tiTCP:$(APP_PORT) -sTCP:LISTEN | head -1)."; \
		echo "Arretez-le (kill <pid>) puis relancez make app."; \
		exit 1; \
	else \
		echo "Lancement interface: http://$(APP_HOST):$(APP_PORT) (rechargement automatique)"; \
		(cd app && VITE_CHURN_RETENTION_AI_AGENTS_API_BASE_URL=http://$(API_HOST):$(API_PORT) \
			exec ./node_modules/.bin/vite --host $(APP_HOST) --port $(APP_PORT) --strictPort) > "$(APP_LOG)" 2>&1 & \
		echo $$! > "$(APP_PID)"; \
		sleep 2; \
		echo "Logs: $(APP_LOG)"; \
	fi

app-stop:
	$(call stop_service,Interface,$(APP_PID),$(APP_PORT))

app-restart: app-stop app

mlflow:
	@mkdir -p $(LOG_DIR) $(PID_DIR)
	@if [ -f "$(MLFLOW_PID)" ] && kill -0 "$$(cat $(MLFLOW_PID))" 2>/dev/null; then \
		echo "MLflow deja lance: http://$(MLFLOW_HOST):$(MLFLOW_PORT)"; \
	else \
		echo "Lancement MLflow: http://$(MLFLOW_HOST):$(MLFLOW_PORT)"; \
		mkdir -p "$(MLFLOW_DIR)/artifacts"; \
		MLFLOW_TRACKING_URI=sqlite:///$(MLFLOW_DIR)/mlflow.db \
		MLFLOW_REGISTRY_URI=sqlite:///$(MLFLOW_DIR)/mlflow.db \
			$(POETRY) run mlflow server \
			--backend-store-uri sqlite:///$(MLFLOW_DIR)/mlflow.db \
			--default-artifact-root file://$(MLFLOW_DIR)/artifacts \
			--registry-store-uri sqlite:///$(MLFLOW_DIR)/mlflow.db \
			--host $(MLFLOW_HOST) \
			--port $(MLFLOW_PORT) \
			--workers 1 > "$(MLFLOW_LOG)" 2>&1 & \
		echo $$! > "$(MLFLOW_PID)"; \
		sleep 3; \
		echo "Logs: $(MLFLOW_LOG)"; \
	fi

mlflow-stop:
	$(call stop_service,MLflow,$(MLFLOW_PID),$(MLFLOW_PORT))

mlflow-restart: mlflow-stop mlflow

# The API and the interface are always restarted, so they never keep old code or an old .env.
start: postgres api-stop app-stop api app
	@echo ""
	@echo "$(PROJECT_NAME) lance."
	@echo "Interface: http://$(APP_HOST):$(APP_PORT)"
	@echo "API:       http://$(API_HOST):$(API_PORT)"
	@echo "Pour tout arreter: make stop"

stop: api-stop app-stop mlflow-stop postgres-stop

restart: stop start

logs:
	@tail -n 20 -f $(API_LOG) $(APP_LOG)

status:
	@echo "Docker/PostgreSQL:"
	@docker compose ps || true
	@echo ""
	@echo "Process locaux:"
	@if [ -f "$(API_PID)" ] && kill -0 "$$(cat $(API_PID))" 2>/dev/null; then \
		echo "API running pid=$$(cat $(API_PID)) http://$(API_HOST):$(API_PORT)"; \
	else \
		echo "API stopped http://$(API_HOST):$(API_PORT)"; \
	fi
	@if [ -f "$(APP_PID)" ] && kill -0 "$$(cat $(APP_PID))" 2>/dev/null; then \
		echo "APP running pid=$$(cat $(APP_PID)) http://$(APP_HOST):$(APP_PORT)"; \
	else \
		echo "APP stopped http://$(APP_HOST):$(APP_PORT)"; \
	fi
	@if [ -f "$(MLFLOW_PID)" ] && kill -0 "$$(cat $(MLFLOW_PID))" 2>/dev/null; then \
		echo "MLFLOW running pid=$$(cat $(MLFLOW_PID)) http://$(MLFLOW_HOST):$(MLFLOW_PORT)"; \
	else \
		echo "MLFLOW stopped http://$(MLFLOW_HOST):$(MLFLOW_PORT)"; \
	fi

data-status:
	@$(PYTHON) -c "from pathlib import Path; files=['data/raw/churn_retention_ai_agents_csv/dim_customer.csv','data/raw/churn_retention_ai_agents_csv/customer_360_snapshot.csv','data/raw/churn_retention_ai_agents_csv/churn_label.csv','reports/tables/retention_priority_queue.csv','reports/tables/retention_recommendation.csv','reports/tables/shap_summary.csv'];\
print('Artefacts Churn Retention AI Agents');\
[print(f'{f}: {sum(1 for _ in Path(f).open(encoding=\"utf-8\"))-1} rows' if Path(f).exists() else f'{f}: missing') for f in files]"

test:
	$(POETRY) run pytest

eval-agentic:
	$(PYTHON) evaluation/run_evaluation.py

check-agents-live:
	$(PYTHON) evaluation/live_conversation_check.py

lint:
	$(POETRY) run ruff check .

format:
	$(POETRY) run ruff format .

clean-logs:
	rm -f $(API_LOG) $(APP_LOG) $(MLFLOW_LOG)
