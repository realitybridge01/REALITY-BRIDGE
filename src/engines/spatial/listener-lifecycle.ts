export interface SpatialListenerClient {
  query(sql: string): Promise<unknown>;
  on(event: "notification", listener: (message: { channel: string; payload?: string }) => void): this;
  on(event: "error", listener: (error: Error) => void): this;
  on(event: "end", listener: () => void): this;
  removeAllListeners(event: "notification" | "error" | "end"): this;
  release(destroy?: boolean): void;
}

export interface SpatialListenerTimer {
  unref?: () => void;
}

export interface SpatialListenerDependencies {
  connect: () => Promise<SpatialListenerClient>;
  dispatch: (payload: string) => void;
  onConnected?: () => void;
  onDisconnected?: () => void;
  onReconnectScheduled?: () => void;
  schedule?: (callback: () => void, delayMs: number) => SpatialListenerTimer;
  cancel?: (timer: SpatialListenerTimer) => void;
  retryDelayMs?: number;
}

/**
 * Owns one PostgreSQL LISTEN connection and its reconnect lifecycle.
 * Dependencies are injectable so connection, disconnect, retry and shutdown
 * transitions can be exercised without a live database.
 */
export function createSpatialEventListenerController(dependencies: SpatialListenerDependencies) {
  const schedule = dependencies.schedule ?? ((callback, delayMs) => setTimeout(callback, delayMs));
  const cancel = dependencies.cancel ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const retryDelayMs = dependencies.retryDelayMs ?? 3000;
  let generation = 0;
  let stopped = true;
  let client: SpatialListenerClient | null = null;
  let reconnectTimer: SpatialListenerTimer | null = null;
  let activeStop: (() => void) | null = null;

  const start = (onReady?: () => void): (() => void) => {
    activeStop?.();
    stopped = false;
    const currentGeneration = ++generation;

    const isCurrent = () => !stopped && currentGeneration === generation;
    const scheduleReconnect = () => {
      if (!isCurrent() || reconnectTimer) return;
      dependencies.onReconnectScheduled?.();
      reconnectTimer = schedule(() => {
        reconnectTimer = null;
        void connectListener();
      }, retryDelayMs);
      reconnectTimer.unref?.();
    };

    const connectListener = async (): Promise<void> => {
      if (!isCurrent() || client) return;
      let nextClient: SpatialListenerClient;
      try {
        nextClient = await dependencies.connect();
      } catch {
        scheduleReconnect();
        return;
      }
      if (!isCurrent()) {
        nextClient.release();
        return;
      }

      client = nextClient;
      dependencies.onConnected?.();
      let disconnected = false;
      const disconnect = (_error?: Error) => {
        if (disconnected) return;
        disconnected = true;
        if (client === nextClient) client = null;
        dependencies.onDisconnected?.();
        try { nextClient.release(true); } catch {}
        scheduleReconnect();
      };

      nextClient.on("notification", (message) => {
        if (message.channel === "rb_spatial_events" && message.payload) {
          dependencies.dispatch(message.payload);
        }
      });
      nextClient.on("error", disconnect);
      nextClient.on("end", disconnect);

      try {
        await nextClient.query("LISTEN rb_spatial_events");
        if (isCurrent() && client === nextClient) {
          try { onReady?.(); } catch {}
        }
      } catch {
        disconnect();
      }
    };

    void connectListener();
    const stop = () => {
      if (currentGeneration !== generation) return;
      stopped = true;
      if (reconnectTimer) cancel(reconnectTimer);
      reconnectTimer = null;
      const activeClient = client;
      client = null;
      if (activeClient) {
        activeClient.removeAllListeners("notification");
        activeClient.removeAllListeners("error");
        activeClient.removeAllListeners("end");
        activeClient.release(true);
      }
      if (activeStop === stop) activeStop = null;
    };
    activeStop = stop;
    return stop;
  };

  const close = () => {
    activeStop?.();
    stopped = true;
    generation++;
    if (reconnectTimer) cancel(reconnectTimer);
    reconnectTimer = null;
    const activeClient = client;
    client = null;
    if (activeClient) {
      activeClient.removeAllListeners("notification");
      activeClient.removeAllListeners("error");
      activeClient.removeAllListeners("end");
      activeClient.release(true);
    }
  };

  return { start, close };
}
