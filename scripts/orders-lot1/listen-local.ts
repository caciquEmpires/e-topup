import {once} from 'node:events';
import {createServer, type RequestListener} from 'node:http';

/** Bind only to loopback. Reject on bind errors before handing off teardown. */
export async function listenLocal(handler: RequestListener) {
  const server = createServer(handler);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
  } catch (error) {
    server.close();
    throw error;
  }
}
