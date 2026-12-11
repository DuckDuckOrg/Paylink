#!/usr/bin/env node
// Fails when the Node or Prisma version is not pinned to the same value in
// every place that installs, builds, or ships a service.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const failures = [];
const apps = readdirSync(join(root, 'backend/apps'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const nodeVersion = read('.node-version').trim();
const nodeMajor = nodeVersion.split('.')[0];
const nvmrc = read('backend/.nvmrc').trim();

if (nvmrc !== nodeVersion) {
  failures.push(`backend/.nvmrc: expected ${nodeVersion}, found ${nvmrc}`);
}

for (const app of apps) {
  const pkg = JSON.parse(read(`backend/apps/${app}/package.json`));
  const dockerNode = read(`backend/apps/${app}/Dockerfile`).match(/ARG NODE_VERSION=(\S+)/)?.[1];
  const dockerPrisma = read(`backend/apps/${app}/Dockerfile`).match(/npm i -g prisma@(\S+)/)?.[1];
  const prismaClient = pkg.dependencies['@prisma/client'];
  const prismaCli = pkg.devDependencies.prisma;

  if (dockerNode !== nodeVersion) {
    failures.push(`${app}/Dockerfile: expected Node ${nodeVersion}, found ${dockerNode}`);
  }
  if (dockerPrisma !== prismaCli) {
    failures.push(`${app}/Dockerfile migrate stage: expected prisma@${prismaCli}, found ${dockerPrisma}`);
  }
  if (!pkg.engines?.node?.startsWith(nodeMajor)) {
    failures.push(`${app}/package.json engines.node: expected ${nodeMajor}.x, found ${pkg.engines?.node}`);
  }
  if (prismaClient !== prismaCli) {
    failures.push(`${app}: Prisma CLI/client mismatch: ${prismaCli} vs ${prismaClient}`);
  }
  const prismaMajor = prismaClient?.split('.')[0];
  if (!read('devenv.nix').includes(`prisma-engines_${prismaMajor}`)) {
    failures.push(`devenv.nix does not pin prisma-engines_${prismaMajor}`);
  }
}

const rootPkg = JSON.parse(read('backend/package.json'));
const prismaClient = rootPkg.devDependencies['@prisma/client']?.replace(/^\^/, '');
const appClient = JSON.parse(read(`backend/apps/${apps[0]}/package.json`)).dependencies['@prisma/client'];
if (prismaClient !== appClient) {
  failures.push(`backend/package.json @prisma/client: expected ${appClient}, found ${prismaClient}`);
}

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}

console.log(`Versions aligned: Node ${nodeVersion}, Prisma ${appClient}.`);
