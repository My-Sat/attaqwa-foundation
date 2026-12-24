const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { scripts } = require('../package.json');

function startup(env = {}) {
  const state = { handlers: {}, messages: [], exits: [] };
  const app = { set(name, value) { state[name] = value; } };
  const server = {
    listen(port) { state.listenPort = port; },
    on(event, handler) { state.handlers[event] = handler; },
    address() { return { port: state.listenPort }; },
  };
  const dependencies = {
    '../app': app,
    debug: () => () => {},
    http: { createServer(receivedApp) { assert.equal(receivedApp, app); return server; } },
  };
  // Exercise the launcher without opening sockets, loading .env or starting workers.
  vm.runInNewContext(fs.readFileSync('bin/www', 'utf8'), {
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    process: { env, exit(code) { state.exits.push(code); } },
    console: { log(text) { state.messages.push(text); }, error(text) { state.messages.push(text); } },
  }, { filename: 'bin/www' });
  return state;
}

test('development aliases use the local server launcher without Unix-only environment syntax', () => {
  assert.equal(scripts.start, 'node ./bin/www');
  assert.equal(scripts.dev, 'nodemon ./bin/www');
  assert.equal(scripts.devstart, 'npm run dev');
  assert.equal(scripts.serverstart, 'npm run dev');
});

test('server launcher defaults to port 3001 and accepts a PORT override', () => {
  assert.equal(startup().listenPort, 3001);
  const state = startup({ PORT: '3002' });
  assert.equal(state.port, 3002);
  assert.equal(state.listenPort, 3002);
  state.handlers.listening();
  assert.ok(state.messages.includes('Server running at http://localhost:3002'));
});

test('occupied ports produce an actionable error and a failing exit code', () => {
  const state = startup();
  state.handlers.error({ syscall: 'listen', code: 'EADDRINUSE' });
  assert.match(state.messages.join('\n'), /Port 3001 is already in use/);
  assert.match(state.messages.join('\n'), /set PORT/);
  assert.deepEqual(state.exits, [1]);
});
