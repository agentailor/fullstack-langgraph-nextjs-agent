/**
 * Writes SSE frames to a stream whose reader may go away. Once the client disconnects, every
 * write is dropped instead of throwing, so the caller keeps draining the run: it finishes and is
 * saved to the thread's checkpoint whether or not anyone is watching. Before, the first write
 * after a disconnect threw and the run stopped mid-way.
 * While connected it also writes a `: ping` comment every 15 s, so a tunnel or proxy does not
 * close a stream that is only waiting on a slow tool.
 */
export interface SseSink {
  /** A `data:` frame; false once the client is gone. */
  send(data: unknown): boolean;
  /** A named event with a JSON payload. */
  event(name: string, data: unknown): boolean;
  /** A comment line, e.g. to establish the stream. */
  comment(text: string): boolean;
  /** Marks the client as gone; called from the stream's `cancel()`. */
  disconnect(): void;
  readonly connected: boolean;
  close(): void;
}

/** A tunnel or proxy closes a stream that looks idle; a slow tool can be silent for over a minute. */
export const HEARTBEAT_INTERVAL_MS = 15_000;
const PING = ": ping\n\n";

export function createSseSink(
  controller: ReadableStreamDefaultController<Uint8Array>,
  options: { heartbeatMs?: number } = {},
): SseSink {
  const encoder = new TextEncoder();
  let connected = true;
  let timer: ReturnType<typeof setInterval> | undefined;

  const stopHeartbeat = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const write = (frame: string): boolean => {
    if (!connected) return false;
    try {
      controller.enqueue(encoder.encode(frame));
      return true;
    } catch {
      // The stream closed between the client leaving and cancel() reaching us.
      connected = false;
      stopHeartbeat();
      return false;
    }
  };

  // A comment line: the browser's EventSource ignores it, so nothing reaches the chat.
  timer = setInterval(() => write(PING), options.heartbeatMs ?? HEARTBEAT_INTERVAL_MS);
  // Never keeps the process alive on its own.
  timer.unref?.();

  return {
    send: (data) => write(`data: ${JSON.stringify(data)}\n\n`),
    event: (name, data) => write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`),
    comment: (text) => write(`: ${text}\n\n`),
    disconnect: () => {
      connected = false;
      stopHeartbeat();
    },
    get connected() {
      return connected;
    },
    close: () => {
      stopHeartbeat();
      if (!connected) return;
      connected = false;
      try {
        controller.close();
      } catch {
        // Already closed by the client.
      }
    },
  };
}
