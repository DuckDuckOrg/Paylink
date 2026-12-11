#!/usr/bin/env bash
# Kafka helper for the local devenv broker. Mirrors the Compose `kafka` and
# `kafka-init` services: broker lifecycle through the devenv process manager,
# topic contract creation, and small producer/consumer helpers.
set -euo pipefail

STATE_DIR="${DEVENV_STATE:-$PWD/.devenv/state}/kafka"
BROKERS="${KAFKA_BROKERS:-127.0.0.1:9092}"
BROKER="${BROKERS%%,*}"
TOPICS=(
  paylink.payments
  paylink.payment-results
  paylink.biller-events
  paylink.notifications
  paylink.audit
)

usage() {
  cat <<'EOF'
Usage: kafka <command>

Broker:
  up                start the Kafka process in the background
  down              stop the Kafka process
  restart           restart the Kafka process
  status            show process status and broker readiness
  logs              show Kafka logs
  reset             stop the broker and delete its local state (asks first)

Topics:
  topics            create the topic contract (idempotent)
  list              list topics
  consume <topic>   print messages from the beginning
  produce <topic>   publish lines from stdin
EOF
}

require_kafka() {
  command -v kafka-topics.sh >/dev/null || {
    echo "kafka CLI not on PATH; run inside the devenv shell" >&2
    exit 1
  }
}

wait_for_broker() {
  require_kafka
  for _ in $(seq 1 30); do
    if kafka-broker-api-versions.sh --bootstrap-server "$BROKER" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "Kafka not reachable at $BROKER" >&2
  return 1
}

case "${1:-}" in
  up)
    devenv up -d kafka
    ;;
  down)
    devenv processes stop kafka
    ;;
  restart)
    devenv processes restart kafka
    ;;
  status)
    devenv processes status kafka || true
    if kafka-broker-api-versions.sh --bootstrap-server "$BROKER" >/dev/null 2>&1; then
      echo "Kafka ready at $BROKER"
    else
      echo "Kafka not reachable at $BROKER"
      exit 1
    fi
    ;;
  logs)
    devenv processes logs kafka
    ;;
  topics)
    wait_for_broker
    for topic in "${TOPICS[@]}"; do
      kafka-topics.sh --bootstrap-server "$BROKER" --create --if-not-exists \
        --topic "$topic" --partitions 1 --replication-factor 1
    done
    ;;
  list)
    wait_for_broker
    kafka-topics.sh --bootstrap-server "$BROKER" --list
    ;;
  consume)
    topic="${2:?topic required}"
    wait_for_broker
    kafka-console-consumer.sh --bootstrap-server "$BROKER" --topic "$topic" --from-beginning
    ;;
  produce)
    topic="${2:?topic required}"
    wait_for_broker
    kafka-console-producer.sh --bootstrap-server "$BROKER" --topic "$topic"
    ;;
  reset)
    read -r -p "Delete Kafka state at $STATE_DIR? [y/N] " answer
    [[ "$answer" == [yY] ]] || exit 0
    devenv processes stop kafka >/dev/null 2>&1 || true
    rm -rf "$STATE_DIR"
    echo "Kafka state deleted"
    ;;
  *)
    usage
    exit 1
    ;;
esac
