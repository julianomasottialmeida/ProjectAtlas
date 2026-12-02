import { z } from 'zod';

const id = z.string().uuid();
const label = z.string().trim().min(1);
const coordinate = z.number().finite();
const fields = z.record(z.string(), z.string());
const node = z.object({
  id, position: z.object({ x: coordinate, y: coordinate }),
  parentId: id.nullable(), width: z.number().min(80).max(10000).optional(),
  height: z.number().min(60).max(10000).optional(),
  title: label, category: label, fields,
  fieldOrder: z.array(label).optional(), hiddenFields: z.array(label).optional(),
  source: z.enum(['user', 'repository', 'ai']).default('user')
});
const edge = z.object({
  id, from: id, to: id, relation: label, bidirectional: z.boolean(),
  description: z.string(), conditions: z.string().default(''),
  rules: z.string().default(''), notes: z.string().default('')
});
export const graphSchema = z.object({
  nodes: z.array(node),
  edges: z.array(edge),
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
  const active = new Map();
  const cycles = [];
  for (const {id} of graph.nodes) {
    if (done.has(id)) continue;
    const path = [{id, next: 0}];
    active.set(id, 0);
    while (path.length) {
      const current = path.at(-1);
      const targets = outgoing.get(current.id);
      if (current.next === targets.length) {
        active.delete(current.id);
        done.add(current.id);
        path.pop();
        continue;
      }
      const target = targets[current.next++];
      const previous = active.get(target);
      if (previous !== undefined) {
        if (cycles.length < 100) cycles.push([...path.slice(previous).map(entry => entry.id), target]);
      } else if (!done.has(target)) {
        active.set(target, path.length);
        path.push({id: target, next: 0});
      }
    }
  }
  return {
    disconnected: graph.nodes.filter(node => !connected.has(node.id)).map(node => node.id),
    incomplete: graph.nodes.filter(node => node.category === 'Funcionalidade' && !node.fields['Critérios de aceitação']?.trim()).map(node => node.id),
    cycles
  };
}
