import { fileURLToPath } from 'node:url';
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RequestMethod, Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AuthRbacController } from '../../apps/s1-access-security/src/auth-rbac/auth-rbac.controller';
import { WebhookIngressController } from '../../apps/s1-access-security/src/webhook-ingress/webhook-ingress.controller';
import { AccountsWalletController } from '../../apps/s2-account-ledger/src/account-ledger/accounts-wallet.controller';
import { AuditController } from '../../apps/s2-account-ledger/src/audit-trail/audit.controller';
import { FeesCommissionsController } from '../../apps/s3-payment-orchestration/src/fees-commissions/fees-commissions.controller';
import { PaymentsController } from '../../apps/s3-payment-orchestration/src/payments/payments.controller';
import { UnknownResolutionController } from '../../apps/s3-payment-orchestration/src/unknown-resolution/unknown-resolution.controller';
import { FraudCheckController } from '../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.controller';
import { BillerCatalogController } from '../../apps/s5-biller-integration/src/biller-catalog/biller-catalog.controller';
import { NotificationController } from '../../apps/s6-notification/src/notifications/notification.controller';
import { AdminAnalyticsController } from '../../apps/s7-reconciliation/src/admin-analytics/admin-analytics.controller';
import { ReconciliationController } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation.controller';

const controllers: Array<{ service: string; controller: Type<unknown> }> = [
  { service: 's1', controller: AuthRbacController },
  { service: 's1', controller: WebhookIngressController },
  { service: 's2', controller: AccountsWalletController },
  { service: 's2', controller: AuditController },
  { service: 's3', controller: PaymentsController },
  { service: 's3', controller: UnknownResolutionController },
  { service: 's3', controller: FeesCommissionsController },
  { service: 's4', controller: FraudCheckController },
  { service: 's5', controller: BillerCatalogController },
  { service: 's6', controller: NotificationController },
  { service: 's7', controller: ReconciliationController },
  { service: 's7', controller: AdminAnalyticsController },
];

const openApi = readFileSync(
  join(fileURLToPath(new URL('.', import.meta.url)), '../../../docs/api/openapi.yaml'),
  'utf8',
);

interface Operation {
  method: string;
  path: string;
  service?: string;
}

function documentedOperations(): Operation[] {
  const operations: Operation[] = [];
  let path: string | undefined;
  let method: string | undefined;

  for (const line of openApi.split('\n')) {
    const pathMatch = line.match(/^ {2}(\/\S*):\s*$/);
    if (pathMatch) {
      path = pathMatch[1];
      method = undefined;
      continue;
    }

    const methodMatch = line.match(/^ {4}(get|post|put|patch|delete):\s*$/);
    if (path && methodMatch) {
      method = methodMatch[1].toUpperCase();
      operations.push({ method, path });
      continue;
    }

    const serviceMatch = line.match(/^ {6}x-service: (\S+)\s*$/);
    if (serviceMatch && method) {
      operations[operations.length - 1].service = serviceMatch[1];
    }
  }

  return operations;
}

function controllerOperations(service: string, controller: Type<unknown>): Operation[] {
  const base = Reflect.getMetadata(PATH_METADATA, controller) ?? '';
  const operations: Operation[] = [];

  for (const property of Object.getOwnPropertyNames(controller.prototype)) {
    if (property === 'constructor') continue;

    const methodId = Reflect.getMetadata(METHOD_METADATA, controller.prototype[property]) as
      RequestMethod | undefined;
    if (methodId === undefined) continue;

    const route = Reflect.getMetadata(PATH_METADATA, controller.prototype[property]);
    const routes = Array.isArray(route) ? route : [route ?? ''];
    for (const suffix of routes) {
      const path = `/${[base, suffix].join('/').split('/').filter(Boolean).join('/')}`.replace(
        /:(\w+)/g,
        '{$1}',
      );
      operations.push({ method: RequestMethod[methodId], path, service });
    }
  }

  return operations;
}

const asKey = ({ method, path }: Operation) => `${method} ${path}`;

describe('HTTP route contract', () => {
  const documented = documentedOperations();
  const implemented = controllers.flatMap(({ service, controller }) =>
    controllerOperations(service, controller),
  );

  it('documents unique operations', () => {
    // The assignment baseline was 42; later slices added documented routes.
    expect(documented.length).toBeGreaterThanOrEqual(46);
    expect(new Set(documented.map(asKey)).size).toBe(documented.length);
  });

  it('implements exactly the documented method and path pairs', () => {
    expect(implemented.map(asKey).sort()).toEqual(documented.map(asKey).sort());
  });

  it('maps every documented operation to its owning service', () => {
    expect(new Set(implemented.map(asKey)).size).toBe(implemented.length);
    expect(documented.filter((operation) => !operation.service)).toEqual([]);
    expect(
      documented.map((operation) => ({
        route: asKey(operation),
        service: operation.service,
        implemented: implemented.find((candidate) => asKey(candidate) === asKey(operation))
          ?.service,
      })),
    ).toEqual(
      documented.map((operation) => ({
        route: asKey(operation),
        service: operation.service,
        implemented: operation.service,
      })),
    );
  });
});
