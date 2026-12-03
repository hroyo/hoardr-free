#!/usr/bin/env node
const lane = process.env.HOARDR_LANE;
const laneFiles = process.env.HOARDR_LANE_ENV_FILES ?? "";

if (!["dev", "prod"].includes(lane ?? "")) {
  console.error("Refusing to run a lane-dependent package script without HOARDR_LANE. Use the root :dev/:prod command instead.");
  process.exit(2);
}

if (!laneFiles.split(":").some((file) => file.endsWith(`env/${lane}.env`))) {
  console.error(`Refusing to run: env/${lane}.env was not explicitly loaded by the root lane command.`);
  process.exit(2);
}

if (process.env.EXPO_NO_DOTENV !== "1") {
  console.error("Refusing to run because implicit dotenv loading is not disabled. Use the root lane command.");
  process.exit(2);
}
