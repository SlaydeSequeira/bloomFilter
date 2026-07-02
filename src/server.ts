import { createApp } from "./app";
import { config } from "./config";
import { FilterService } from "./core/filterService";
import { randomUsernames } from "./demo/usernames";

function main() {
  const service = new FilterService(config.bloomBits, config.bloomHashes);

  if (config.seedOnBoot > 0) {
    for (const name of randomUsernames(config.seedOnBoot)) service.add(name);
    console.log(`seeded ${config.seedOnBoot} random usernames`);
  }

  const app = createApp(service);
  const server = app.listen(config.port, () => {
    console.log(`bloom-filter-service listening on :${config.port}`);
    console.log(`filter: m=${config.bloomBits} bits, k=${config.bloomHashes} hashes`);
  });

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down...`);
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main();
