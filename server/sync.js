import { createHash } from 'node:crypto';
import { z } from 'zod';
import { allowedRepositories } from './github.js';

const configured = (process.env.ATLAS_GITHUB_SYNC_REPOSITORIES || '').split(',').map(value => value.trim()).filter(Boolean);
export const syncRepositories = process.env.ATLAS_GITHUB_WRITE_TOKEN
  ? allowedRepositories.filter(repo => configured.includes(repo)) : [];

const standardCategories = new Set('Projeto,Módulo,Funcionalidade,Tela,Botão,Componente,Processo,Decisão,Regra de negócio,Banco de dados,Campo de dados,API,Integração,Automação,Bug,Melhoria,Tarefa,Indicador,Documento,Anotação'.split(','));
const standardRelations = new Set('Depende de,Alimenta,Executa,Valida,Contém,Consulta,Atualiza,Calcula,Aciona,Substitui,Comunica-se com'.split(','));
const file = '/contents/docs/project-atlas/project.json';
const sum = text => createHash('sha256').update(text).digest('hex');

export function publicLayout(projectId, graph) {
  const nodes = graph.nodes.map(({id, parentId, position, width, height, category, source}) => ({
    id, parentId, position: {x: position.x, y: position.y}, width, height,
    category: standardCategories.has(category) ? category : 'Personalizada', source
  }));
  const edges = graph.edges.map(({id, from, to, relation, bidirectional}) => ({
    id, from, to, relation: standardRelations.has(relation) ? relation : 'Personalizada', bidirectional
  }));
  return JSON.stringify({id: projectId, format: 'projectatlas-layout-v1', graph: {nodes, edges}}, null, 2) + '\n';
}

async function githubRequest(repository, path, method = 'GET', body) {
  const response = await fetch('https://api.github.com/repos/' + repository + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + process.env.ATLAS_GITHUB_WRITE_TOKEN,
      'X-GitHub-Api-Version': '2022-11-28'
    },
    body: body && JSON.stringify(body)
  });
  const data = response.ok ? await response.json() : null;
  return {status: response.status, data};
}

async function syncPrivateRepository(row) {
  const {status, data} = await githubRequest(row.repository, '');
  if (status !== 200 || data?.private !== true || typeof data.default_branch !== 'string') return {status: 'error'};
  const branch = data.default_branch;
  return applySync(row, (repository, method, body) =>
    method === 'GET'
      ? githubRequest(repository, file + '?ref=' + encodeURIComponent(branch))
      : githubRequest(repository, file, 'PUT', {...body, branch}));
}

export async function applySync(row, request) {
  const content = publicLayout(row.project_id, row.graph);
  const digest = sum(content);
  if (Buffer.byteLength(content) > 950000) return {status: 'error'};
  const remote = await request(row.repository, 'GET');
  if (remote.status !== 200 && remote.status !== 404) return {status: 'error'};
  const current = remote.data?.sha ?? null;
  if (remote.status === 200 && (remote.data?.type !== 'file' || !/^[a-f0-9]{40}$/.test(current ?? ''))) return {status: 'conflict'};
  if (current && remote.data.encoding === 'base64' && typeof remote.data.content === 'string' &&
      Buffer.from(remote.data.content, 'base64').toString('utf8') === content) {
    return {status: 'synced', sha: current, digest};
  }
  if (current !== row.remote_sha) return {status: 'conflict'};
  if (current && digest === row.synced_digest) return {status: 'synced', sha: current, digest};
  const updated = await request(row.repository, 'PUT', {
    message: 'Update ProjectAtlas layout',
    content: Buffer.from(content).toString('base64'),
    ...(current && {sha: current})
  });
  if (updated.status === 409 || updated.status === 422) return {status: 'conflict'};
  const sha = updated.data?.content?.sha;
  if (![200, 201].includes(updated.status) || !/^[a-f0-9]{40}$/.test(sha ?? '')) return {status: 'error'};
  return {status: 'synced', sha, digest};
}

export function registerSync(app, pool) {
  const path = '/api/projects/:id/github/sync';
  const repoState = 'repository,interval_minutes,status,synced_revision';
  app.get(path, async (req, res) => {
    const {rows: [sync]} = await pool.query('SELECT ' + repoState + ' FROM project_github_sync WHERE project_id=$1', [req.project.id]);
    res.json({repositories: syncRepositories, sync: sync ?? null});
  });
  app.put(path, async (req, res) => {
    const {repository, intervalMinutes} = z.object({
      repository: z.string(), intervalMinutes: z.union([z.literal(0), z.number().int().min(5).max(1440)])
    }).parse(req.body);
    if (!syncRepositories.includes(repository)) return res.status(403).json({error: 'Destino GitHub sem permissão de escrita'});
    try {
      const {rows: [sync]} = await pool.query(`
        INSERT INTO project_github_sync (project_id,repository,interval_minutes) VALUES ($1,$2,$3)
        ON CONFLICT (project_id) DO UPDATE SET interval_minutes=$3, next_run=now()
          WHERE project_github_sync.repository=$2 RETURNING ${repoState}
      `, [req.project.id, repository, intervalMinutes]);
      if (!sync) return res.status(409).json({error: 'O destino deste projeto já está configurado'});
      res.json(sync);
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({error: 'Outro projeto já usa este destino'});
      throw e;
    }
  });
  async function syncOne(projectId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const {rows: [row]} = await client.query(`
        SELECT s.*,p.graph,p.revision FROM project_github_sync s JOIN projects p ON p.id=s.project_id
        WHERE ($1::uuid IS NOT NULL AND s.project_id=$1) OR
              ($1::uuid IS NULL AND s.interval_minutes>0 AND s.next_run<=now() AND s.status<>'conflict')
        ORDER BY s.next_run LIMIT 1 FOR UPDATE OF s SKIP LOCKED
      `, [projectId ?? null]);
      if (!row) {
        await client.query('COMMIT');
        return null;
      }
      let result = {status: 'error'};
      if (syncRepositories.includes(row.repository)) {
        try { result = await syncPrivateRepository(row); }
        catch (e) { console.error('Falha na sincronização GitHub:', e.name); }
      }
      const {rows: [updated]} = await client.query(`
        UPDATE project_github_sync
        SET status=$2, remote_sha=COALESCE($3,remote_sha), synced_digest=COALESCE($4,synced_digest),
            synced_revision=COALESCE($5,synced_revision), next_run=now() + interval '1 minute' * GREATEST(interval_minutes, 5)
        WHERE project_id=$1 RETURNING ${repoState}
      `, [row.project_id, result.status, result.sha ?? null, result.digest ?? null, result.status === 'synced' ? row.revision : null]);
      await client.query('COMMIT');
      return updated;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally { client.release(); }
  }
  app.post(path, async (req, res) => {
    const result = await syncOne(req.project.id);
    if (!result) return res.status(409).json({error: 'Configure a sincronização ou aguarde a operação atual'});
    res.json(result);
  });
  const timer = syncRepositories.length ? setInterval(() => {
    void syncOne().catch(e => console.error('Agendador GitHub:', e.code ?? e.name));
  }, 30000) : null;
  timer?.unref();
  return () => clearInterval(timer);
}
