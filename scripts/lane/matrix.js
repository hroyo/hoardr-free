export const laneCommandMatrix = {
  start: {
    description: "run lane-local development servers against the selected lane",
    dev: "pnpm start:dev",
    prod: "pnpm start:prod"
  },
  "start:mobile": {
    description: "run only the Expo mobile dev server with the selected lane public config",
    dev: "node scripts/lane/run.js dev start:mobile",
    prod: "node scripts/lane/run.js prod start:mobile"
  },
  build: {
    description: "build lane-agnostic artifacts with the selected lane env",
    dev: "pnpm build:dev",
    prod: "pnpm build:prod"
  },
  deploy: {
    description: "deploy the same build to the selected lane's explicit Vercel projects",
    dev: "pnpm deploy:dev",
    prod: "pnpm deploy:prod"
  },
  "deploy:api": {
    description: "deploy only the API Vercel project when the marketing web lane must remain untouched",
    dev: "pnpm deploy:api:dev",
    prod: "pnpm deploy:api:prod"
  },
  "db:push": {
    description: "push the Drizzle schema to the selected lane database",
    dev: "pnpm db:push:dev",
    prod: "pnpm db:push:prod"
  },
  "db:migrate": {
    description: "run checked-in migrations against the selected lane database",
    dev: "pnpm db:migrate:dev",
    prod: "pnpm db:migrate:prod"
  },
  "build:mobile": {
    description: "build the native app through EAS with explicit lane/profile pairing",
    dev: "pnpm build:mobile:dev",
    prod: "pnpm build:mobile:prod"
  },
  "export:web": {
    description: "export the Expo web build (client-only, ADR-7) with the selected lane env",
    dev: "pnpm export:web:dev",
    prod: "pnpm export:web:prod"
  },
  "deploy:web": {
    description: "export then deploy the Expo web build to EAS Hosting for the selected lane",
    dev: "pnpm deploy:web:dev",
    prod: "pnpm deploy:web:prod"
  },
  "ingest:craigslist": {
    description: "archive Craigslist SF free raw captures to R2 and ingest normalized listings through apps/api",
    dev: "pnpm ingest:craigslist:dev",
    prod: "pnpm ingest:craigslist:prod"
  }
};

export function renderLaneMatrix(command) {
  const rows = Object.entries(laneCommandMatrix)
    .map(([, spec]) => `  ${spec.dev}  |  ${spec.prod} — ${spec.description}`)
    .join("\n");
  const prefix = command ? `Refusing ambiguous command '${command}'. Lane selection is mandatory (ADR-2).\n\n` : "Lane command matrix:\n\n";
  return `${prefix}Valid commands:\n${rows}\n\nLane is selected explicitly by the command suffix, never by ambient shell state.`;
}
