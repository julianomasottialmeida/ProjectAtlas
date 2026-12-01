import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applySync, publicLayout } from '../server/sync.js';

const node = {
  id: randomUUID(), parentId: null, position: {x: 10, y: 20}, category: 'Categoria interna',
  title: 'Nome confidencial', fields: {Senha: 'valor confidencial'}, source: 'user'
};
const row = {project_id: randomUUID(), repository: 'owner/project', graph: {nodes: [node], edges: []}, remote_sha: null};

test('layout sincronizado contém apenas os campos estruturais autorizados', () => {
  const result = publicLayout(row.project_id, row.graph);
  assert.doesNotMatch(result, /confidencial|Categoria interna|Senha/);
  const card = JSON.parse(result).graph.nodes[0];
  assert.equal(card.id, node.id);
  assert.equal(card.category, 'Personalizada');
  assert.deepEqual(card.position, node.position);
});

test('cria com escopo limitado e reaproveita conteúdo idêntico após nova tentativa', async () => {
  const sha = 'a'.repeat(40);
  let payload;
  const result = await applySync(row, async (repo, method, body) => {
    assert.equal(repo, row.repository);
    if (method === 'GET') return {status: 404};
    payload = body;
    return {status: 201, data: {content: {sha}}};
  });
  assert.equal(result.status, 'synced');
  assert.equal(result.sha, sha);
  assert.equal(payload.sha, undefined);
  const reused = await applySync(row, async (_repo, method) => {
    assert.equal(method, 'GET');
    return {status: 200, data: {type: 'file', sha, encoding: 'base64', content: payload.content}};
  });
  assert.deepEqual(reused, result);
});

test('detecta alteração externa e envia SHA esperado na atualização autorizada', async () => {
  const previous = 'a'.repeat(40);
  const next = 'b'.repeat(40);
  const result = await applySync({...row, remote_sha: previous}, async (_repo, method) => {
    assert.equal(method, 'GET');
    return {status: 200, data: {type: 'file', sha: next}};
  });
  assert.equal(result.status, 'conflict');
  const raced = await applySync({...row, remote_sha: previous}, async (_repo, method, body) => {
    if (method === 'GET') return {status: 200, data: {type: 'file', sha: previous}};
    assert.equal(body.sha, previous);
    return {status: 409};
  });
  assert.equal(raced.status, 'conflict');
});
