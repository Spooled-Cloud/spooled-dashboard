/**
 * MSW Server for Node.js testing environment
 */

import { http, HttpResponse, passthrough } from 'msw';
import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/**
 * A request that no handler knows fails like a network that is down. Let through, it would
 * reach the live API: its 401 signs the user out, seconds later and in the middle of another test.
 * A server that a test starts itself listens on 127.0.0.1; the API of the tests is `localhost`.
 */
const nothingLeaves = http.all('*', ({ request }) =>
  new URL(request.url).hostname === '127.0.0.1' ? passthrough() : HttpResponse.error()
);

export const server = setupServer(...handlers, nothingLeaves);
