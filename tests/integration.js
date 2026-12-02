import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';

const port = 14309;
const base = 'http://127.0.0.1:' + port;
const password = randomUUID();
const email = 'test-' + randomUUID() + '@example.test';
const mcpToken = randomUUID();
const outsider = 'test-' + randomUUID() + '@example.test';
let processHandle;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
async function stop() {
  const child = processHandle;
  processHandle = undefined;
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await once(child, 'exit');
}
const privateOrigin = 'https://127.0.0.1:' + port;
const privateHeaders = {Origin: privateOrigin};
async function start(account, projectId, privateMode = false) {
  processHandle = spawn(process.execPath, ['server/index.js'], {env: {
    ...process.env, PORT: String(port), COOKIE_SECURE: 'false', ATLAS_ADMIN_EMAIL: account, ATLAS_ADMIN_PASSWORD: password,
    ...(projectId && {ATLAS_MCP_TOKEN: mcpToken, ATLAS_MCP_PROJECT_ID: projectId}),
    ATLAS_PRIVATE_MODE: String(privateMode),
    ...(privateMode && {
      ATLAS_PRIVATE_OWNER_EMAIL: account, ATLAS_PRIVATE_ORIGIN: privateOrigin, ATLAS_BIND_ADDRESS: '127.0.0.1'
    })
  }, stdio: 'inherit'});
  for (let attempt = 0; attempt < 80; attempt++) {
    if (processHandle.exitCode !== null) throw new Error('API encerrou antes do teste');
    if (await fetch(base + '/api/health').then(res => res.ok).catch(() => false)) return;
    await wait(100);
  }
  throw new Error('API sem resposta');
}
async function req(path, method = 'GET', body, cookie, headers) {
  const response = await fetch(base + '/api' + path, {
    method, headers: {...(body && {'Content-Type': 'application/json'}), ...(cookie && {Cookie: cookie}), ...headers},
    body: body && JSON.stringify(body)
  });
  return {status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0]};
}
test('login, autorização, grafo, conflitos, histórico e persistência após reinício', async () => {
  assert.ok(process.env.DATABASE_URL, 'Aponte DATABASE_URL para um PostgreSQL de teste');
  try {
    await start(email);
    assert.equal((await req('/projects')).status, 401);
    assert.equal((await req('/login', 'POST', {email, password: 'invalid'})).status, 401);
    const login = await req('/login', 'POST', {email, password});
    assert.equal(login.status, 200);
    const created = await req('/projects', 'POST', {name: 'Projeto de teste'}, login.cookie);
    assert.equal(created.status, 201);
    const path = '/projects/' + created.body.id;
    const parent = {id: randomUUID(), title: 'Entrada', category: 'Módulo', source: 'user', position: {x: 10, y: 25}, parentId: null, fields: {}};
    const child = {...parent, id: randomUUID(), title: 'Saída', parentId: parent.id, fields: {Objetivo: 'Persistir'}};
    const edge = {id: randomUUID(), from: parent.id, to: child.id, relation: 'Contém', bidirectional: false, description: 'Hierarquia', conditions: '', rules: '', notes: ''};
    const graph = {nodes: [parent, child], edges: [edge], categories: []};
    assert.equal((await req(path, 'PUT', {revision: 1, graph}, login.cookie)).body.revision, 2);
    assert.equal((await req(path, 'PUT', {revision: 1, graph}, login.cookie)).status, 409);
    assert.equal((await req(path + '/versions', 'GET', undefined, login.cookie)).body.length, 2);
    const attachmentPath = path + '/cards/' + child.id + '/attachments';
    const uploaded = await req(attachmentPath, 'POST', {name: 'notes.txt', data: Buffer.from('nota').toString('base64')}, login.cookie);
    assert.equal(uploaded.status, 201);
    await stop();
    await start(outsider, created.body.id);
    const otherLogin = await req('/login', 'POST', {email: outsider, password});
    assert.equal(otherLogin.status, 200);
    assert.equal((await req(path, 'GET', undefined, otherLogin.cookie)).status, 404);
    const otherProject = await req('/projects', 'POST', {name: 'Projeto de outro proprietário'}, otherLogin.cookie);
    assert.equal(otherProject.status, 201);
    const reopened = await req(path, 'GET', undefined, login.cookie);
    assert.deepEqual(reopened.body.graph, graph);
    const attachment = await fetch(base + '/api' + attachmentPath + '/' + uploaded.body.id, {headers: {Cookie: login.cookie}});
    assert.equal(attachment.headers.get('content-type'), 'application/octet-stream');
    assert.equal(await attachment.text(), 'nota');
    const invoke = (method, params, token) => fetch(base + '/mcp', {
      method: 'POST', headers: {'Content-Type':'application/json', ...(token && {Authorization: 'Bearer ' + token})},
      body: JSON.stringify({jsonrpc:'2.0', id: 1, method, params})
    });
    assert.equal((await invoke('tools/list')).status, 401);
    assert.ok((await (await invoke('initialize', {protocolVersion:'2025-03-26'}, mcpToken)).json()).result.capabilities.tools);
    const context = await (await invoke('tools/call', {name:'get_project'}, mcpToken)).json();
    assert.equal(JSON.parse(context.result.content[0].text).id, created.body.id);
    await stop();
    await start(email, undefined, true);
    const wrongHostStatus = await new Promise((resolve, reject) => {
      get(base + '/api/projects', {headers: {Host: 'other.example.test'}}, res => {
        res.resume();
        resolve(res.statusCode);
      }).on('error', reject);
    });
    assert.equal(wrongHostStatus, 403);
    assert.equal((await req('/me', 'GET', undefined, undefined, privateHeaders)).body.privateMode, true);
    const privateProjects = await req('/projects', 'GET', undefined, otherLogin.cookie, privateHeaders);
    assert.deepEqual(privateProjects.body.map(project => project.id), [created.body.id]);
    assert.deepEqual((await req(path, 'GET', undefined, undefined, privateHeaders)).body.graph, graph);
    assert.equal((await req(path + '/versions', 'GET', undefined, undefined, privateHeaders)).body.length, 2);
    const privateAttachment = await fetch(base + '/api' + attachmentPath + '/' + uploaded.body.id, {headers: privateHeaders});
    assert.equal(await privateAttachment.text(), 'nota');
    assert.equal((await req(path, 'PUT', {revision: 2, graph})).status, 403);
    assert.equal((await req(path, 'PUT', {revision: 2, graph}, undefined, {...privateHeaders, Origin: 'https://other.example.test'})).status, 403);
    assert.equal((await req(path, 'PUT', {revision: 2, graph}, undefined, privateHeaders)).body.revision, 3);
    const largeGraph = {
      ...graph,
      nodes: graph.nodes.map(node => ({...node, fields: {...node.fields, Descrição: 'a'.repeat(2200000)}}))
    };
    assert.equal((await req(path, 'PUT', {revision: 3, graph: largeGraph}, undefined, privateHeaders)).body.revision, 4);
    await stop();
    await start(email);
    assert.equal((await req(path, 'GET', undefined, login.cookie)).body.graph.nodes[0].fields.Descrição.length, 2200000);
    const restored = await req(path + '/versions/1/restore', 'POST', {revision: 4}, login.cookie);
    assert.equal(restored.body.revision, 5);
    assert.deepEqual((await req(path, 'GET', undefined, login.cookie)).body.graph.nodes, []);
    assert.equal((await req('/logout', 'POST', {}, login.cookie)).status, 200);
    assert.equal((await req(path, 'GET', undefined, login.cookie)).status, 401);
  } finally {
    await stop();
    try {
      await pool.query('DELETE FROM projects WHERE owner_id IN (SELECT id FROM users WHERE email=ANY($1))', [[email, outsider]]);
      await pool.query('DELETE FROM users WHERE email=ANY($1)', [[email, outsider]]);
    } finally { await pool.end(); }
  }
});
