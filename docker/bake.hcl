# Parallel build graph for the seven independent services.
# Run from this directory: `docker buildx bake` (or scripts/docker/build.sh).
# Every service keeps its own Dockerfile, image and migration image; Bake only
# shares BuildKit cache and runs the independent targets concurrently.

variable "PAYLINK_TAG" {
  default = "local"
}

group "default" {
  targets = [
    "s1-access-security",
    "s2-account-ledger",
    "s3-payment-orchestration",
    "s4-fraud-risk",
    "s5-biller-integration",
    "s6-notification",
    "s7-reconciliation",
    "s1-access-security-migrate",
    "s2-account-ledger-migrate",
    "s3-payment-orchestration-migrate",
    "s4-fraud-risk-migrate",
    "s5-biller-integration-migrate",
    "s6-notification-migrate",
    "s7-reconciliation-migrate",
  ]
}

group "services" {
  targets = [
    "s1-access-security",
    "s2-account-ledger",
    "s3-payment-orchestration",
    "s4-fraud-risk",
    "s5-biller-integration",
    "s6-notification",
    "s7-reconciliation",
  ]
}

group "migrations" {
  targets = [
    "s1-access-security-migrate",
    "s2-account-ledger-migrate",
    "s3-payment-orchestration-migrate",
    "s4-fraud-risk-migrate",
    "s5-biller-integration-migrate",
    "s6-notification-migrate",
    "s7-reconciliation-migrate",
  ]
}

target "_service" {
  context = "../backend"
}

target "s1-access-security" {
  inherits   = ["_service"]
  dockerfile = "apps/s1-access-security/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s1-access-security:${PAYLINK_TAG}"]
}

target "s2-account-ledger" {
  inherits   = ["_service"]
  dockerfile = "apps/s2-account-ledger/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s2-account-ledger:${PAYLINK_TAG}"]
}

target "s3-payment-orchestration" {
  inherits   = ["_service"]
  dockerfile = "apps/s3-payment-orchestration/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s3-payment-orchestration:${PAYLINK_TAG}"]
}

target "s4-fraud-risk" {
  inherits   = ["_service"]
  dockerfile = "apps/s4-fraud-risk/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s4-fraud-risk:${PAYLINK_TAG}"]
}

target "s5-biller-integration" {
  inherits   = ["_service"]
  dockerfile = "apps/s5-biller-integration/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s5-biller-integration:${PAYLINK_TAG}"]
}

target "s6-notification" {
  inherits   = ["_service"]
  dockerfile = "apps/s6-notification/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s6-notification:${PAYLINK_TAG}"]
}

target "s7-reconciliation" {
  inherits   = ["_service"]
  dockerfile = "apps/s7-reconciliation/Dockerfile"
  target     = "runtime"
  tags       = ["paylink/s7-reconciliation:${PAYLINK_TAG}"]
}

target "s1-access-security-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s1-access-security/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s1-access-security-migrate:${PAYLINK_TAG}"]
}

target "s2-account-ledger-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s2-account-ledger/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s2-account-ledger-migrate:${PAYLINK_TAG}"]
}

target "s3-payment-orchestration-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s3-payment-orchestration/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s3-payment-orchestration-migrate:${PAYLINK_TAG}"]
}

target "s4-fraud-risk-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s4-fraud-risk/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s4-fraud-risk-migrate:${PAYLINK_TAG}"]
}

target "s5-biller-integration-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s5-biller-integration/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s5-biller-integration-migrate:${PAYLINK_TAG}"]
}

target "s6-notification-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s6-notification/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s6-notification-migrate:${PAYLINK_TAG}"]
}

target "s7-reconciliation-migrate" {
  inherits   = ["_service"]
  dockerfile = "apps/s7-reconciliation/Dockerfile"
  target     = "migrate"
  tags       = ["paylink/s7-reconciliation-migrate:${PAYLINK_TAG}"]
}
