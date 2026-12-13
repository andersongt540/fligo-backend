const test = require('node:test');
const assert = require('node:assert/strict');

test('exports the Express app without starting an HTTP listener', () => {
  const app = require('../src/app');

  assert.equal(typeof app, 'function');
  assert.equal(typeof app.listen, 'function');
});
