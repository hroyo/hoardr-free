#!/usr/bin/env node
import { renderLaneMatrix } from "./matrix.js";

console.error(renderLaneMatrix(process.argv[2]));
process.exit(2);
