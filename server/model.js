import { z } from 'zod';

const id = z.string().uuid();
const label = z.string().trim().min(1).max(160);
const coordinate = z.number().finite();
const fields = z.record(z.string().max(160), z.string().max(20000));
const node = z.object({
  id, position: z.object({ x: coordinate, y: coordinate }),
  parentId: id.nullable(), width: z.number().min(80).max(10000).optional(),
  height: z.number().min(60).max(10000).optional(),
  title: label, category: label, fields,
  fieldOrder: z.array(label).max(200).optional(), hiddenFields: z.array(label).max(200).optional(),
  source: z.enum(['user', 'repository', 'ai']).default('user')
});
const edge = z.object({
  id, from: id, to: id, relation: label, bidirectional: z.boolean(),
  description: z.string().max(20000), conditions: z.string().max(20000).default(''),
  rules: z.string().max(20000).default(''), notes: z.string().max(20000).default('')
});
export const graphSchema = z.object({
  nodes: z.array(node).max(4000),
  edges: z.array(edge).max(8000),
  categories: z.array(z.object({ name: label, color: z.string().regex(/^#[0-9a-f]{6}$/i), icon: z.string().max(12) })).max(100).default([])
}).superRefine((graph, ctx) => {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const edgeIds = new Set(graph.edges.map(edge => edge.id));
  const issue = message => ctx.addIssue({ code: 'custom', message });
  if (nodes.size !== graph.nodes.length || edgeIds.size !== graph.edges.length) issue('Identificadores duplicados');
  const checked = new Set();
  for (const node of graph.nodes) {
    const path = new Set();
    let current = node;
    while (current && !checked.has(current.id)) {
      if (path.has(current.id)) { issue('Hierarquia circular'); break; }
      path.add(current.id);
      if (!current.parentId) break;
      current = nodes.get(current.parentId);
      if (!current) issue('Quadrante pai inexistente');
    }
    for (const entry of path) checked.add(entry);
  }
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) issue('Conexão sem quadrante correspondente');
  }
});
export const nameSchema = z.object({ name: label });
export const saveSchema = z.object({ graph: graphSchema, revision: z.number().int().positive() });
export const uuidSchema = id;
export const emptyGraph = { nodes: [], edges: [], categories: [] };

export function analyze(graph) {
  const connected = new Set(graph.edges.flatMap(edge => [edge.from, edge.to]));
  const outgoing = new Map(graph.nodes.map(node => [node.id, []]));
  for (const edge of graph.edges.filter(edge => edge.relation === 'Depende de')) {
    outgoing.get(edge.from).push(edge.to);
    if (edge.bidirectional) outgoing.get(edge.to).push(edge.from);
  }
  const done = new Set();
  const active = new Set();
  const cycles = [];
  function visit(id) {
    if (active.has(id)) {
      const path = [...active];
      cycles.push([...path.slice(path.indexOf(id)), id]);
      return;
    }
    if (done.has(id)) return;
    active.add(id);
    for (const target of outgoing.get(id)) visit(target);
    active.delete(id);
    done.add(id);
  }
  for (const node of graph.nodes) visit(node.id);
  return {
    disconnected: graph.nodes.filter(node => !connected.has(node.id)).map(node => node.id),
    incomplete: graph.nodes.filter(node => node.category === 'Funcionalidade' && !node.fields['Critérios de aceitação']?.trim()).map(node => node.id),
    cycles
  };
}
