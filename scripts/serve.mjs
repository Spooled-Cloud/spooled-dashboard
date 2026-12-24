/* global process, setTimeout */

/**
 * Start the built server and stop it when the container is told to.
 *
 * In a container Node is process 1, and Linux gives that process no default reaction to SIGTERM:
 * every stop waited for the grace period (10 seconds in Docker, 30 in Kubernetes) and ended with
 * a kill. Now the server takes no new connections, finishes what it is answering, and leaves.
 */
process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { startServer } = await import('../dist/server/entry.mjs');
const { server, done } = startServer();

/** Longest wait for open answers. The pages are small, so more would only be a hung client. */
const DRAIN_MS = 5_000;

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    server.server.close();
    // Kept-alive connections with nothing to do would hold the server open.
    server.server.closeIdleConnections();
    setTimeout(() => process.exit(0), DRAIN_MS).unref();
  });
}

await done;
process.exit(0);
