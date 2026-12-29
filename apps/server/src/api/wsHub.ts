import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { FastifyInstance } from "fastify";
import { WebSocket, WebSocketServer } from "ws";
import { VisitorIdSchema, type RealtimeEvent } from "@alders-hollow/shared";

/** Abstracte hub zodat routes en tests los van echte sockets kunnen werken. */
export interface RealtimeHub {
  subscribe(listener: (event: RealtimeEvent) => void): () => void;
  broadcast(event: RealtimeEvent): void;
  subscriberCount(): number;
}

/** In-process pub/sub voor SSE en WebSocket-clients. */
export class WsHub implements RealtimeHub {
  private readonly listeners = new Set<(event: RealtimeEvent) => void>();

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  broadcast(event: RealtimeEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // Een kapotte client mag de simulatie of andere clients nooit blokkeren.
      }
    }
  }

  subscriberCount(): number {
    return this.listeners.size;
  }
}

export interface AttachedRealtimeSocket {
  close(): void;
  clientCount(): number;
}

interface ClientRecord {
  ws: WebSocket;
  visitorId: string | null;
  cleanup: () => void;
}

const DEFAULT_MAX_WS_CLIENTS = 500;
const DEFAULT_MAX_WS_PAYLOAD_BYTES = 64 * 1024;

/**
 * Koppel /ws/world aan de bestaande Fastify HTTP-server.
 * Stuurt bij verbinden direct een hello-event en daarna alle hub-events.
 */
export function attachRealtimeSocket(
  app: FastifyInstance,
  hub: RealtimeHub,
  getHello: () => unknown,
  options: {
    path?: string;
    isOriginAllowed?: (origin: string) => boolean;
    maxClients?: number;
    maxPayloadBytes?: number;
    /** Called after the last identified socket for a visitor closes. */
    onVisitorDisconnect?: (visitorId: string) => void;
  } = {},
): AttachedRealtimeSocket {
  const wsPath = options.path ?? "/ws/world";
  const maxClients = options.maxClients ?? DEFAULT_MAX_WS_CLIENTS;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: options.maxPayloadBytes ?? DEFAULT_MAX_WS_PAYLOAD_BYTES,
  });
  const clients = new Set<ClientRecord>();

  const safeHello = (): RealtimeEvent => {
    const at = new Date().toISOString();
    let data: unknown = null;
    try {
      data = getHello();
    } catch {
      data = null;
    }
    return { type: "hello", at, data };
  };

  wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
    let visitorId: string | null = null;
    try {
      const parsed = VisitorIdSchema.safeParse(
        new URL(request.url ?? "/", "http://localhost").searchParams.get("visitor_id") ?? "",
      );
      if (parsed.success) visitorId = parsed.data;
    } catch {
      visitorId = null;
    }

    const send = (payload: unknown): void => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // negeer verzendfout bij sluitende socket
      }
    };

    send(safeHello());

    const unsubscribe = hub.subscribe((event) => send(event));
    const record: ClientRecord = { ws, visitorId, cleanup: () => unsubscribe() };
    clients.add(record);

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      unsubscribe();
      clients.delete(record);
      if (!visitorId) return;
      const stillConnected = [...clients].some((client) => client.visitorId === visitorId);
      if (stillConnected) return;
      try {
        options.onVisitorDisconnect?.(visitorId);
      } catch {
        // Een fout bij het laten vallen mag de socket-cleanup nooit blokkeren.
      }
    };

    ws.on("message", (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (typeof message !== "object" || message === null || !("type" in message)) return;
      const type = (message as { type?: unknown }).type;
      if (type === "ping") {
        send({ type: "pong", at: new Date().toISOString() });
      } else if (type === "subscribe") {
        send(safeHello());
      }
    });
    ws.on("close", cleanup);
    ws.on("error", cleanup);
  });

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    let pathname = "";
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== wsPath) {
      socket.destroy();
      return;
    }
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : null;
    if (origin && options.isOriginAllowed && !options.isOriginAllowed(origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    if (clients.size >= maxClients) {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nRetry-After: 5\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  };

  app.server.on("upgrade", onUpgrade);

  return {
    close(): void {
      app.server.off("upgrade", onUpgrade);
      for (const client of [...clients]) {
        try {
          client.cleanup();
          client.ws.terminate();
        } catch {
          // negeer
        }
      }
      clients.clear();
      try {
        wss.close();
      } catch {
        // negeer
      }
    },
    clientCount(): number {
      return clients.size;
    },
  };
}
