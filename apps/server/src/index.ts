import type { FastifyServerOptions } from "fastify";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { endpointHost, loadConfig } from "./config";
import { AppDatabase } from "./db/Database";
import { WorldEngine } from "./sim/WorldEngine";
import { WorldPropsState } from "./sim/WorldPropsState";
import { HandsService } from "./sim/HandsService";
import { DecisionWorker } from "./brain/DecisionWorker";
import { buildServer, isOriginAllowed } from "./api/app";
import { attachRealtimeSocket, WsHub } from "./api/wsHub";

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const hub = new WsHub();
  const emit = (event: RealtimeEvent): void => hub.broadcast(event);

  const engine = new WorldEngine(config, store, { residentWants: true });
  const worker = new DecisionWorker({ config, store, engine, onEvent: emit });

  let ready = true;
  const app = await buildServer({
    config,
    store,
    engine,
    worker,
    hub,
    isReady: () => ready,
    logger: { level: config.logLevel } as FastifyServerOptions["logger"],
  });

  engine.setCallbacks({
    onDecisionNeeded: (trigger) => worker.requestDecision(trigger),
    onSleepBegan: (worldDay) => worker.requestConsolidation(worldDay),
    onHelpCompleted: (input) => {
      // De reactie mag door het brein geformuleerd worden; de motor toont al een korte terugvaltekst.
      const target = worker as unknown as { requestHelpReaction?: (value: typeof input) => void };
      if (typeof target.requestHelpReaction === "function") target.requestHelpReaction(input);
    },
    onEvent: emit,
  });

  const handsForDisconnect = new HandsService(new WorldPropsState(store, config), () => ({ x: 0, z: 0 }));
  const attached = attachRealtimeSocket(app, hub, () => engine.getNow(), {
    isOriginAllowed: (origin) => isOriginAllowed(origin, config),
    onVisitorDisconnect: (visitorId) => {
      const dropped = handsForDisconnect.dropAll(visitorId);
      if (!dropped.ok) return;
      for (const prop of dropped.props) {
        emit({ type: "world_props_updated", at: new Date().toISOString(), data: { prop } });
      }
    },
  });

  worker.start();
  await app.listen({ port: config.port, host: config.host });
  engine.start();

  console.log(`[alders-hollow] Alder's Hollow luistert op http://${config.host}:${config.port}`);
  console.log(`[alders-hollow] Web: ${config.webOrigin} | LLM: ${endpointHost(config.llm.small.baseUrl)} (${config.llm.small.model})`);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    ready = false;
    console.log(`[alders-hollow] ${signal} ontvangen, netjes afsluiten...`);
    try {
      engine.stop();
    } catch {
      // negeer fout bij stoppen
    }
    try {
      worker.stop();
    } catch {
      // negeer fout bij stoppen
    }
    try {
      attached.close();
    } catch {
      // negeer fout bij sluiten sockets
    }
    try {
      // Sluit ook open SSE-verbindingen zodat de server niet blijft hangen.
      app.server.closeAllConnections?.();
    } catch {
      // negeer fout bij geforceerd sluiten
    }
    try {
      await app.close();
    } catch {
      // negeer fout bij sluiten server
    }
    try {
      store.close();
    } catch {
      // negeer fout bij sluiten database
    }
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[alders-hollow] opstarten mislukt: ${message}`);
  process.exit(1);
});
