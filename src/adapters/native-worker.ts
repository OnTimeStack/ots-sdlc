// Isolate native grammar runtimes from the host. Only emit the bounded report.
import { inspectGraph } from "./architecture.js";
try {
  const result = await inspectGraph();
  process.stdout.write(JSON.stringify(result));
} catch {
  process.exitCode = 2;
}
