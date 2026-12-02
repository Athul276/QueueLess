const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { mock } = require('node:test');
const Token = require('../models/Token');
const Counter = require('../models/Counter');
const tokens = require('../controllers/tokenController');
const counters = require('../controllers/counterController');

afterEach(() => mock.restoreAll());

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; } };
}

for (const action of ['skipToken', 'cancelToken', 'completeToken']) {
  test(`${action} preserves completed history`, async () => {
    mock.method(Token, 'findById', async () => ({ status: 'COMPLETED', user: 'u1' }));
    const res = response();
    await tokens[action]({ params: { id: 't1' }, user: { role: 'admin' } }, res);
    assert.equal(res.statusCode, 400);
  });
}

test('waiting tickets cannot be completed before being called', async () => {
  mock.method(Token, 'findById', async () => ({ status: 'WAITING' }));
  const res = response();
  await tokens.completeToken({ params: { id: 't1' } }, res);
  assert.equal(res.statusCode, 400);
});

test('busy counters cannot be deleted or reassigned', async () => {
  mock.method(Counter, 'findById', async () => ({ currentServingToken: 't1', service: 's1' }));
  for (const [action, body] of [['deleteCounter', {}], ['updateCounter', { service: 's2' }],
    ['updateCounter', { status: 'INACTIVE' }]]) {
    const res = response();
    await counters[action]({ params: { id: 'c1' }, body }, res);
    assert.equal(res.statusCode, 400);
  }
});

test('public queue validates service IDs before querying', async () => {
  const res = response();
  await tokens.getPublicQueue({ query: { serviceId: 'invalid' } }, res);
  assert.equal(res.statusCode, 400);
});

test('public queue uses a projection without personal data', async () => {
  let projection;
  let filter;
  const query = { select(fields) { projection = fields; return this; },
    populate() { return this; }, sort() { return Promise.resolve([]); } };
  mock.method(Token, 'find', (value) => { filter = value; return query; });
  const res = response();
  await tokens.getPublicQueue({ query: {} }, res);
  assert.deepEqual(filter.status.$in, ['CALLED', 'WAITING']);
  assert.equal(projection, 'tokenNumber status service counter sequenceNumber');
  assert.deepEqual(res.body, { success: true, activeQueue: [] });
});

test('inactive counters cannot dispatch tickets', async () => {
  mock.method(Counter, 'findById', () => ({ populate: async () => ({
    status: 'INACTIVE', service: { _id: 's1', status: 'ACTIVE' },
  }) }));
  const res = response();
  await tokens.callNextToken({ body: { counterId: 'c1' } }, res);
  assert.equal(res.statusCode, 400);
});

test('dispatch rejects tickets from another department before completing the current ticket', async () => {
  mock.method(Counter, 'findById', () => ({ populate: async () => ({
    status: 'BUSY', service: { _id: 's1', status: 'ACTIVE' }, currentServingToken: 'current',
  }) }));
  mock.method(Token, 'findById', async () => ({ status: 'WAITING', service: 's2' }));
  const res = response();
  await tokens.callNextToken({ body: { counterId: 'c1', tokenId: 't1' } }, res);
  assert.equal(res.statusCode, 400);
});

test('public queue route is accessible while admin monitoring stays protected', async () => {
  const express = require('express');
  const app = express();
  app.use('/api/tokens', require('../routes/tokenRoutes'));
  const query = { select() { return this; }, populate() { return this; },
    sort() { return Promise.resolve([]); } };
  mock.method(Token, 'find', () => query);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const publicResponse = await fetch(`${base}/api/tokens/queue`);
    assert.equal(publicResponse.status, 200);
    assert.deepEqual(await publicResponse.json(), { success: true, activeQueue: [] });
    const adminResponse = await fetch(`${base}/api/tokens/admin/monitoring`);
    assert.equal(adminResponse.status, 401);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
