## Summary

<!-- What changed and why? -->

## Checklist

- [ ] `npm run format:check` and `npm run lint` pass
- [ ] `npm run build` passes
- [ ] `npm test` passes
- [ ] `./scripts/verification/verify.sh` passes when Docker is available
- [ ] Cross-service or platform changes: full `verify.sh` (CI builds only changed services)
- [ ] Affected service(s) still boot: `cd backend/apps/<service> && npm run start:dev`
- [ ] Route changes update `docs/api/openapi.yaml` and `docs/api/api-endpoints.md`
- [ ] Schema changes add a forward-only migration with a backfill plan if data could be lost
- [ ] Changed `.puml` files pass `plantuml -checkonly`
- [ ] No `.env`, credentials, or build artifacts are committed
- [ ] The CI `ci` check is green
