import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { analyze, graphSchema } from '../server/model.js';

const card = (overrides = {}) => ({
  id: randomUUID(), position: {x: 0, y: 0}, title: 'Quadrante', category: 'Funcionalidade',
  parentId: null, fields: {}, ...overrides
});
const connection = (from, to, overrides = {}) => ({
  id: randomUUID(), from, to, relation: 'Depende de', bidirectional: false, description: '', ...overrides
});
test('preserva hierarquia, origem e propriedades estruturadas', () => {
  const parent = card();
  const child = card({parentId: parent.id, source: 'repository', fields: {Objetivo: 'Planejar'}});
  const result = graphSchema.parse({nodes: [parent, child], edges: [connection(parent.id, child.id)]});
  assert.equal(result.nodes[1].parentId, parent.id);
  assert.equal(result.nodes[1].source, 'repository');
  assert.equal(result.nodes[1].fields.Objetivo, 'Planejar');
});
test('rejeita hierarquia circular e conexões sem destino', () => {
  const parent = card();
  const child = card({parentId: parent.id});
  parent.parentId = child.id;
  const result = graphSchema.safeParse({nodes: [parent, child], edges: [connection(parent.id, randomUUID())]});
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues.map(issue => issue.message), ['Hierarquia circular', 'Conexão sem quadrante correspondente']);
});
test('encontra dependências circulares e funcionalidades incompletas', () => {
  const first = card({fields: {'Critérios de aceitação': 'Concluir'}});
  const second = card({category: 'Módulo'});
  const third = card();
  const graph = {nodes: [first, second, third], edges: [connection(first.id, second.id, {bidirectional: true})]};
  assert.deepEqual(analyze(graph), {disconnected: [third.id], incomplete: [third.id], cycles: [[first.id, second.id, first.id]]});
});
