export type Card = {
  id: string; title: string; category: string; parentId: string | null;
  position: {x: number; y: number}; width?: number; height?: number;
  fields: Record<string, string>; fieldOrder?: string[]; hiddenFields?: string[]; source: 'user' | 'repository' | 'ai';
};
export type Link = {
  id: string; from: string; to: string; relation: string; bidirectional: boolean;
  description: string; conditions: string; rules: string; notes: string;
};
export type Category = {name: string; color: string; icon: string};
export type Graph = {nodes: Card[]; edges: Link[]; categories: Category[]};
export type Project = {id: string; name: string; revision: number; graph: Graph};
export type Version = {revision: number; created_at: string};
export const categories = 'Projeto,Módulo,Funcionalidade,Tela,Botão,Componente,Processo,Decisão,Regra de negócio,Banco de dados,Campo de dados,API,Integração,Automação,Bug,Melhoria,Tarefa,Indicador,Documento,Anotação'.split(',');
export const relations = 'Depende de,Alimenta,Executa,Valida,Contém,Consulta,Atualiza,Calcula,Aciona,Substitui,Comunica-se com'.split(',');
export const fields = 'Descrição|Objetivo|Funcionamento atual|Funcionamento esperado|Regras de negócio|Fórmulas|Entradas e saídas|Validações|Exceções|Requisitos|Critérios de aceitação|Dependências|Arquivos relacionados|Funções relacionadas|APIs relacionadas|Tabelas do banco de dados|Status|Prioridade|Problemas identificados|Melhorias desejadas|Checklist|Comentários|Imagens|Anexos|Links|Trechos de código'.split('|');

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    ...(body !== undefined && {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
  });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error, response.status);
  return data as T;
}
export function descendants(graph: Graph, id: string) {
  const keys = new Set([id]);
  const children = new Map<string, string[]>();
  for (const node of graph.nodes) {
    if (!node.parentId) continue;
    const entries = children.get(node.parentId) || [];
    entries.push(node.id);
    children.set(node.parentId, entries);
  }
  const pending = [id];
  for (let i = 0; i < pending.length; i++) {
    for (const child of children.get(pending[i]) || []) {
      if (keys.has(child)) continue;
      keys.add(child);
      pending.push(child);
    }
  }
  return keys;
}
export function createId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
