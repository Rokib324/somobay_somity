#!/usr/bin/env bash
set -euo pipefail

ES_HOME="${ES_HOME:-$HOME/elasticsearch/elasticsearch-8.17.3}"
PID_FILE="$HOME/elasticsearch/elasticsearch.pid"
LOG_FILE="$HOME/elasticsearch/elasticsearch-8.17.3/logs/somity-startup.log"
NODE_URL="${ELASTICSEARCH_NODE:-http://127.0.0.1:9200}"
CMD="${1:-status}"

is_healthy() {
  curl -sf --max-time 2 "$NODE_URL/_cluster/health" >/dev/null 2>&1
}

start_es() {
  if is_healthy; then
    echo "Elasticsearch is already running at $NODE_URL"
    curl -s "$NODE_URL/_cluster/health"
    echo ""
    exit 0
  fi

  if [ -x "$ES_HOME/bin/elasticsearch" ]; then
    echo "Starting native Elasticsearch from $ES_HOME..."
    mkdir -p "$(dirname "$LOG_FILE")"
    nohup "$ES_HOME/bin/elasticsearch" -d -p "$PID_FILE" >"$LOG_FILE" 2>&1 || true

    for _ in $(seq 1 45); do
      if is_healthy; then
        echo "Elasticsearch is ready at $NODE_URL"
        curl -s "$NODE_URL/_cluster/health"
        echo ""
        exit 0
      fi
      sleep 1
    done

    echo "Timed out waiting for Elasticsearch. Last startup log:"
    tail -n 30 "$LOG_FILE" 2>/dev/null || true
    exit 1
  elif command -v docker >/dev/null 2>&1; then
    echo "Native runtime not found at $ES_HOME; starting via Docker Compose..."
    docker compose -f docker-compose.elasticsearch.yml up -d
  else
    echo "Neither native Elasticsearch ($ES_HOME) nor Docker was found."
    exit 1
  fi
}

stop_es() {
  if [ -f "$PID_FILE" ]; then
    PID="$(cat "$PID_FILE")"
    if kill -0 "$PID" 2>/dev/null; then
      kill "$PID"
      echo "Stopped Elasticsearch (PID $PID)."
    fi
    rm -f "$PID_FILE"
  elif command -v docker >/dev/null 2>&1; then
    docker compose -f docker-compose.elasticsearch.yml stop
  else
    echo "No running Elasticsearch PID file found."
  fi
}

status_es() {
  if is_healthy; then
    curl -s "$NODE_URL"
    echo ""
    curl -s "$NODE_URL/_cluster/health"
    echo ""
  else
    echo "Elasticsearch is NOT reachable at $NODE_URL"
    exit 1
  fi
}

case "$CMD" in
  start) start_es ;;
  stop) stop_es ;;
  restart) stop_es; sleep 1; start_es ;;
  status) status_es ;;
  *)
    echo "Usage: $0 {start|stop|restart|status}"
    exit 1
    ;;
esac
