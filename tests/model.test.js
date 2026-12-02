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

test('preserva textos longos e aceita grafos acima dos limites antigos sem estourar a pilha', () => {
  const long = 'x'.repeat(25000);
  const nodes = Array.from({length: 10001}, (_, index) => card(index === 0 ? {title: long, fields: {Descrição: long}} : {}));
  const edges = nodes.slice(1).map((node, index) => connection(nodes[index].id, node.id, {description: index === 0 ? long : ''}));
  const graph = graphSchema.parse({nodes, edges});
  assert.equal(graph.nodes[0].title, long);
  assert.equal(graph.nodes[0].fields.Descrição, long);
  assert.equal(graph.edges[0].description, long);
  assert.equal(graph.nodes.length, 10001);
  assert.equal(graph.edges.length, 10000);
  assert.deepEqual(analyze(graph).cycles, []);
});
