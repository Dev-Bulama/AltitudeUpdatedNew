// Shared by the tests that need a real MySQL or MariaDB.
import knex from 'knex';
import request from 'supertest';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT = '3306', TEST_DB_USER = 'root', TEST_DB_PASSWORD = '' } = process.env;
export const TEST_DB_NAME = process.env.TEST_DB_NAME || '';

/** Makes an empty database and points the app at it. Each test file has its
 *  own, so they can run side by side. The name always ends in _test. */
export async function emptyDatabase(part, env = {}) {
  if (!/^\w+_test$/.test(TEST_DB_NAME)) throw new Error('TEST_DB_NAME must end in _test: these tests empty it.');
  const name = TEST_DB_NAME.replace(/_test$/, `${part}_test`), connection = { host: TEST_DB_HOST, port: Number(TEST_DB_PORT), user: TEST_DB_USER, password: TEST_DB_PASSWORD }, root = knex({ client: 'mysql2', connection });
  try { await root.raw('DROP DATABASE IF EXISTS ??', [name]); await root.raw('CREATE DATABASE ?? CHARACTER SET utf8mb4', [name]); } finally { await root.destroy(); }
  Object.assign(process.env, { DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: name, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD, ...env });
  return import('../src/db/connection.js');
}
/** A browser: keeps cookies, and sends the hidden form token like a real page. */
export function browserFor(app) {
  const agent = request.agent(app); let token = '';
  const learn = (r) => { token = /name="_csrf" value="(\w+)"/.exec(r.text || '')?.[1] || token; return r; };
  return { agent, get: async (u) => learn(await agent.get(u)), post: async (u, data = {}) => agent.post(u).type('form').send({ _csrf: token, ...data }), forget: () => { token = ''; }, token: () => token };
}
