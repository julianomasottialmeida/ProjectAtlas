import { strToU8, zipSync } from 'fflate';
import { descendants, type Graph, type Project } from './model';

export function selectGraph(graph: Graph, id: string | null, scope: string): Graph {
  if (!id || scope === 'project') return graph;
  const keep = scope === 'module' ? descendants(graph, id) : new Set([id]);
  if (scope === 'dependencies') {
    for (const edge of graph.edges) {
      if (edge.relation !== 'Depende de') continue;
      if (edge.from === id) keep.add(edge.to);
      if (edge.bidirectional && edge.to === id) keep.add(edge.from);
    }
  }
  return {...graph, nodes: graph.nodes.filter(n => keep.has(n.id)), edges: graph.edges.filter(e => keep.has(e.from) && keep.has(e.to))};
}
const line = (text: string) => text.replaceAll('\n', ' ').replace(/[\\`*_{}\[\]<>]/g, '\\$&');
export function markdown(project: Project, graph: Graph, filter?: string) {
  const cards = graph.nodes.map(card => [
    '## ' + line(card.title),
    'ID: ' + card.id,
    'Categoria: ' + line(card.category),
    'Origem: ' + card.source,
    ...(card.parentId ? ['Quadrante pai: ' + card.parentId] : []),
    ...Object.entries(card.fields).filter(([key, val]) => val && (!filter || key === filter))
      .map(([key, val]) => '### ' + line(key) + '\n\n' + val)
  ].join('\n\n'));
  const links = graph.edges.map(e =>
    '- ' + e.from + (e.bidirectional ? ' ↔ ' : ' → ') + e.to + ' · ' + line(e.relation) +
    [e.description, e.conditions, e.rules, e.notes].filter(Boolean).map(text => ' · ' + line(text)).join(''));
  return ['# ' + line(project.name), 'Versão ' + project.revision, ...cards, '## Conexões', links.join('\n')].join('\n\n');
}
export function mermaid(graph: Graph) {
  const id = (key: string) => 'n' + key.replaceAll('-', '');
  const quote = (text: string) => text.replace(/[\n\r|"<>#]/g, ' ');
  return ['flowchart LR', ...graph.nodes.map(n => `  ${id(n.id)}["${quote(n.title)}"]`),
    ...graph.edges.map(e => `  ${id(e.from)} ${e.bidirectional ? '<-->' : '-->'}|${quote(e.relation)}| ${id(e.to)}`)].join('\n');
}
export function download(name: string, data: string | Uint8Array, type: string) {
  const blob = new Blob([typeof data === 'string' ? data : new Uint8Array(data)], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function svgMap(graph: Graph, name: string) {
  const ids = new Set(graph.nodes.map(node => node.id));
  const cards = graph.nodes.filter(n => !n.parentId || !ids.has(n.parentId));
  const visible = new Map(cards.map(card => [card.id, card]));
  let left = 0, top = 0, right = 600, bottom = 330;
  for (const card of cards) {
    const {x, y} = card.position;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + (card.width ?? 220));
    bottom = Math.max(bottom, y + (card.height ?? 95));
  }
  const minX = left - 40, minY = top - 48;
  const width = right - minX + 30, height = bottom - minY + 30;
  const text = (str: string) => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const links = graph.edges.flatMap(edge => {
    const from = visible.get(edge.from), to = visible.get(edge.to);
    if (!from || !to) return [];
    const fx = from.position.x + (from.width ?? 220) / 2, fy = from.position.y + (from.height ?? 95) / 2;
    const tx = to.position.x + (to.width ?? 220) / 2, ty = to.position.y + (to.height ?? 95) / 2;
    const scale = (card: typeof from) => Math.min((card.width ?? 220) / 2 / Math.abs(tx - fx), (card.height ?? 95) / 2 / Math.abs(ty - fy));
    const start = Number.isFinite(scale(from)) ? scale(from) : 0;
    const end = Number.isFinite(scale(to)) ? scale(to) : 0;
    return [`<line x1="${fx + (tx - fx) * start}" y1="${fy + (ty - fy) * start}" x2="${tx - (tx - fx) * end}" y2="${ty - (ty - fy) * end}" stroke="#7176a4" stroke-width="2" marker-end="url(#end)" ${edge.bidirectional ? 'marker-start="url(#end)"' : ''}/>`];
  });
  const boxes = cards.map(n => `<g transform="translate(${n.position.x},${n.position.y})"><rect width="${n.width ?? 220}" height="${n.height ?? 95}" rx="12" fill="white" stroke="#d8dced"/><text x="14" y="26" font-size="12" fill="#654ee2">${text(n.category.slice(0, 24))}</text><text x="14" y="55" font-size="15" fill="#242743">${text(n.title.slice(0, Math.max(5, Math.floor((n.width ?? 220) / 9))))}</text></g>`);
  return {width, height, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}" font-family="sans-serif"><defs><marker id="end" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#7176a4"/></marker></defs><rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#f7f8fb"/><text x="${minX + 16}" y="${minY + 27}" fill="#242743" font-size="18">${text(name)}</text>${links.join('')}${boxes.join('')}</svg>`};
}
export async function exportGraph(format: string, project: Project, graph: Graph, filter?: string, visibleGraph = graph) {
  const name = 'project-atlas';
  if (format === 'json') return download(name + '.json', JSON.stringify({...project, graph}, null, 2), 'application/json');
  if (format === 'md') return download(name + '.md', markdown(project, graph, filter), 'text/markdown');
  if (format === 'mmd') return download(name + '.mmd', mermaid(graph), 'text/plain');
  if (format === 'zip') {
    const json = JSON.stringify({...project, graph}, null, 2);
    const md = markdown(project, graph, filter);
    const diagram = mermaid(graph);
    const prefix = 'docs/project-atlas/';
    const sections: [string, string][] = [
      ['workflows.md', 'Funcionamento esperado'], ['requirements.md', 'Requisitos'],
      ['business-rules.md', 'Regras de negócio'], ['improvements.md', 'Melhorias desejadas']
    ];
    const files = {
      [prefix + 'project.json']: strToU8(json),
      [prefix + 'context-for-ai.md']: strToU8(md),
      [prefix + 'architecture.md']: strToU8('# Arquitetura\n\n```mermaid\n' + diagram + '\n```\n'),
      ...Object.fromEntries(sections.map(([file, field]) => [prefix + file, strToU8(markdown(project, graph, field))]))
    };
    return download(name + '.zip', zipSync(files), 'application/zip');
  }
  const {svg, width, height} = svgMap(visibleGraph, project.name);
  if (format === 'svg') return download(name + '.svg', svg, 'image/svg+xml');
  const url = URL.createObjectURL(new Blob([svg], {type: 'image/svg+xml'}));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 4096 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (format === 'png') {
      const link = document.createElement('a');
      link.href = png;
      link.download = name + '.png';
      link.click();
    } else {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({orientation: width > height ? 'landscape' : 'portrait'});
      const fit = Math.min((doc.internal.pageSize.getWidth() - 20) / width, (doc.internal.pageSize.getHeight() - 20) / height);
      doc.addImage(png, 'PNG', 10, 10, width * fit, height * fit);
      doc.save(name + '.pdf');
    }
  } finally { URL.revokeObjectURL(url); }
}
