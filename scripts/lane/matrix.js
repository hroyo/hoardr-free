export const laneCommandMatrix = {
  start: {
    description: "run lane-local development servers against the selected lane",
    dev: "pnpm start:dev",
    prod: "pnpm start:prod"
  },
  build: {
    description: "build lane-agnostic artifacts with the selected lane env",
    dev: "pnpm build:dev",
    prod: "pnpm build:prod"
  },
  deploy: {
    description: "deploy the same build to the selected lane's explicit Vercel project",
    dev: "pnpm deploy:dev",
    prod: "pnpm deploy:prod"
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
    dev: "pnpm build:mobile:dev (or pnpm build:mobile:preview for a release-shaped dev-lane build)",
    prod: "pnpm build:mobile:prod"
  }
};

export function renderLaneMatrix(command) {
  const rows = Object.entries(laneCommandMatrix)
    .map(([, spec]) => `  ${spec.dev}  |  ${spec.prod} — ${spec.description}`)
    .join("\n");
  const prefix = command ? `Refusing ambiguous command '${command}'. Lane selection is mandatory (ADR-2).\n\n` : "Lane command matrix:\n\n";
  return `${prefix}Valid commands:\n${rows}\n\nLane is selected explicitly by the command suffix, never by ambient shell state.`;
}
