{
  pkgs,
  config,
  ...
}:
{
  languages.javascript = {
    enable = true;
    package = pkgs.nodejs_24;
    npm.enable = true;
  };

  services.postgres = {
    enable = true;
    package = pkgs.postgresql_16;
    initialDatabases = [ { name = "paylink"; user = "paylink"; pass = "paylink"; } ];
    listen_addresses = "127.0.0.1";
  };

  services.redis.enable = true;

  packages = [
    pkgs.plantuml
    pkgs.apacheKafka
    pkgs.prisma-engines_6
    pkgs.osv-scanner
    pkgs.openssl
    pkgs.git
    pkgs.docker-client
    pkgs.bash
    pkgs.curl
    pkgs.jq
  ];

  env = {
    # Follow devenv's port allocation: it picks the next free port when the
    # default is taken, so hardcoded URLs would point at the wrong process.
    DATABASE_URL = "postgresql://paylink:paylink@localhost:${toString config.processes.postgres.ports.main.value}/paylink?schema=public";
    REDIS_URL = "redis://127.0.0.1:${toString config.processes.redis.ports.main.value}";
    KAFKA_BROKERS = "127.0.0.1:9092";
    BETTER_AUTH_URL = "http://localhost:3000";
    ARCJET_MODE = "DRY_RUN";
    PRISMA_SCHEMA_ENGINE_BINARY = "${pkgs.prisma-engines_6}/bin/schema-engine";
    PRISMA_QUERY_ENGINE_LIBRARY = "${pkgs.prisma-engines_6}/lib/libquery_engine.node";
    PRISMA_FMT_BINARY = "${pkgs.prisma-engines_6}/bin/prisma-fmt";
    PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING = "1";
  };

  # Single-node KRaft broker, matching docker/docker-compose.yml. State lives
  # under $DEVENV_STATE/kafka so `devenv gc` does not delete it.
  processes.kafka.exec = ''
    KAFKA_STATE="$DEVENV_STATE/kafka"
    KAFKA_HOME="${pkgs.apacheKafka}"
    mkdir -p "$KAFKA_STATE"

    if [ ! -f "$KAFKA_STATE/server.properties" ]; then
      cat > "$KAFKA_STATE/server.properties" <<EOF
    process.roles=broker,controller
    node.id=1
    controller.quorum.voters=1@127.0.0.1:9093
    listeners=PLAINTEXT://127.0.0.1:9092,CONTROLLER://127.0.0.1:9093
    advertised.listeners=PLAINTEXT://127.0.0.1:9092
    controller.listener.names=CONTROLLER
    listener.security.protocol.map=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT
    inter.broker.listener.name=PLAINTEXT
    log.dirs=$KAFKA_STATE/data
    num.partitions=1
    offsets.topic.replication.factor=1
    transaction.state.log.replication.factor=1
    transaction.state.log.min.isr=1
    group.initial.rebalance.delay.ms=0
    auto.create.topics.enable=false
    EOF
    fi

    if [ ! -f "$KAFKA_STATE/data/meta.properties" ]; then
      CLUSTER_ID=$("$KAFKA_HOME/bin/kafka-storage.sh" random-uuid)
      "$KAFKA_HOME/bin/kafka-storage.sh" format -t "$CLUSTER_ID" -c "$KAFKA_STATE/server.properties"
    fi

    export KAFKA_HEAP_OPTS="-Xmx512m -Xms512m"
    exec "$KAFKA_HOME/bin/kafka-server-start.sh" "$KAFKA_STATE/server.properties"
  '';

  processes.kafka.process-compose.readiness_probe = {
    exec.command = "${pkgs.apacheKafka}/bin/kafka-broker-api-versions.sh --bootstrap-server 127.0.0.1:9092";
    initial_delay_seconds = 10;
    period_seconds = 10;
    timeout_seconds = 5;
    failure_threshold = 12;
  };

  # Mock biller network: ElectroCo 4101, AquaCo 4102, TopUpNet 4103, NetCo files.
  processes.simulators.exec = "exec node simulators/billers.mjs";

  scripts.db.exec = "for app in backend/apps/*; do (cd \"$app\" && npx prisma migrate dev) || exit 1; done";
  scripts.kafka.exec = "exec ${pkgs.bash}/bin/bash ${./scripts/kafka.sh} \"$@\"";
  scripts.verify.exec = "./scripts/verification/verify.sh";
}
