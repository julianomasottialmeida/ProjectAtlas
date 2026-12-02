import express from 'express';
import pg from 'pg';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BlockList, isIPv4 } from 'node:net';
import { z } from 'zod';
import { registerMcp } from './mcp.js';
import { registerSync } from './sync.js';
import { allowedRepositories, loadRepository, repositoryChanges, repositoryMap } from './github.js';
import { analyze, emptyGraph, nameSchema, saveSchema, uuidSchema } from './model.js';

const { DATABASE_URL, ATLAS_ADMIN_EMAIL, ATLAS_ADMIN_PASSWORD } = process.env;
const privateMode = process.env.ATLAS_PRIVATE_MODE === 'true';
const privateOrigin = privateMode ? new URL(process.env.ATLAS_PRIVATE_ORIGIN) : null;
if (privateMode && (privateOrigin.protocol !== 'https:' ||
    privateOrigin.origin !== process.env.ATLAS_PRIVATE_ORIGIN ||
    (process.env.ATLAS_BIND_ADDRESS || '127.0.0.1') !== '127.0.0.1')) {
  throw new Error('O modo privado exige uma origem HTTPS e ATLAS_BIND_ADDRESS=127.0.0.1');
}
const ownerEmail = privateMode ? z.string().email().max(254).parse(process.env.ATLAS_PRIVATE_OWNER_EMAIL).toLowerCase() : null;
const lanOrigin = process.env.ATLAS_LAN_ORIGIN ? new URL(process.env.ATLAS_LAN_ORIGIN) : null;
const lanClients = new BlockList();
if (lanOrigin) {
  const [subnet, prefix, extra] = (process.env.ATLAS_LAN_SUBNET || '').split('/');
  const privateSubnet = /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
  const minPrefix = subnet.startsWith('10.') ? 8 : subnet.startsWith('172.') ? 12 : 16;
  if (!privateMode || lanOrigin.protocol !== 'http:' || lanOrigin.origin !== process.env.ATLAS_LAN_ORIGIN ||
      !isIPv4(lanOrigin.hostname) || !isIPv4(subnet) || !privateSubnet.test(subnet) ||
      extra !== undefined || !/^\d{1,2}$/.test(prefix || '') || Number(prefix) < minPrefix || Number(prefix) > 32) {
    throw new Error('Configure uma origem HTTP local e uma sub-rede IPv4 privada para o modo LAN');
  }
  lanClients.addSubnet(subnet, Number(prefix));
  if (!lanClients.check(lanOrigin.hostname)) throw new Error('A origem LAN deve pertencer à sub-rede configurada');
}
if (!DATABASE_URL && !process.env.PGHOST) throw new Error('Configure DATABASE_URL ou PGHOST');
const pool = new pg.Pool({ connectionString: DATABASE_URL });
await pool.query(await readFile(new URL('../migrations/001_initial.sql', import.meta.url), 'utf8'));
const hash = value => createHash('sha256').update(value).digest('hex');
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE !== 'false', path: '/' };
const lifetime = 7 * 86400000;
const credential = z.object({ email: z.string().email().max(254).transform(email => email.toLowerCase()), password: z.string().min(1).max(256) });
function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
const dummyHash = passwordHash(randomBytes(32).toString('hex'));
function verifyPassword(password, encoded) {
  const [salt, digest] = encoded.split(':');
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex'));
}
if (privateMode && ATLAS_ADMIN_EMAIL && ATLAS_ADMIN_EMAIL.toLowerCase() !== ownerEmail) {
  throw new Error('A conta de bootstrap deve corresponder ao proprietário do modo privado');
}
if (ATLAS_ADMIN_EMAIL || ATLAS_ADMIN_PASSWORD) {
  const admin = credential.parse({ email: ATLAS_ADMIN_EMAIL, password: ATLAS_ADMIN_PASSWORD });
  if (admin.password.length < 12) throw new Error('A senha inicial deve ter pelo menos 12 caracteres');
  await pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING',
    [randomUUID(), admin.email, passwordHash(admin.password)]);
}
const privateOwner = privateMode
  ? (await pool.query('SELECT id, email FROM users WHERE email=$1', [ownerEmail])).rows[0]
  : null;
if (privateMode && !privateOwner) throw new Error('O proprietário configurado para o modo privado não existe');

const app = express();
app.disable('x-powered-by');
if (lanOrigin) {
  app.use((req, res, next) => {
    const host = req.get('Host')?.toLowerCase();
    const peer = req.socket.remoteAddress;
    const localCheck = peer === '127.0.0.1' && req.method === 'GET' && req.path === '/api/health';
    if (localCheck || (host === privateOrigin.host && peer === '127.0.0.1')) return next();
    if (host === lanOrigin.host && isIPv4(peer) && lanClients.check(peer)) {
      res.locals.expectedOrigin = lanOrigin;
      return next();
    }
    res.status(403).json({ error: 'Rede ou origem não autorizada' });
  });
}
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
const readGraph = express.json({ limit: '24mb' });
const readJson = express.json({ limit: '4mb' });
app.use((req, res, next) => {
  const isGraphSave = req.method === 'PUT' && /^\/api\/projects\/[^/]+\/?$/i.test(req.path);
  (isGraphSave ? readGraph : readJson)(req, res, next);
});
registerMcp(app, pool, {token: process.env.ATLAS_MCP_TOKEN, projectId: process.env.ATLAS_MCP_PROJECT_ID});
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (privateMode && req.get('Origin') !== (res.locals.expectedOrigin || privateOrigin).origin) {
    return res.status(403).json({ error: 'Origem não autorizada' });
  }
  if (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site') {
    return res.status(415).json({ error: 'Envie JSON da mesma origem' });
  }
  next();
});
app.get('/api/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});
app.use('/api', (req, res, next) => {
  const origin = res.locals.expectedOrigin || privateOrigin;
  if (privateMode && (req.get('Host')?.toLowerCase() !== origin.host ||
      (req.get('Origin') && req.get('Origin') !== origin.origin) ||
      req.get('Sec-Fetch-Site') === 'cross-site')) {
    return res.status(403).json({ error: 'Origem não autorizada' });
  }
  next();
});
app.get('/api/openapi.json', (req, res) => res.sendFile(fileURLToPath(new URL('./openapi.json', import.meta.url))));
const loginRates = new Map();
app.post('/api/login', async (req, res) => {
  if (privateMode) return res.sendStatus(404);
  const { email, password } = credential.parse(req.body);
  const now = Date.now();
  const ip = req.ip;
  const rate = loginRates.get(ip) ?? { attempts: 0, until: now };
  if (rate.until <= now) { rate.attempts = 0; rate.until = now + 60000; }
  if (rate.attempts >= 10) return res.status(429).json({ error: 'Tente novamente em um minuto' });
  if (loginRates.size >= 10000) {
    for (const [key, value] of loginRates) if (value.until <= now) loginRates.delete(key);
    if (loginRates.size >= 10000 && !loginRates.has(ip)) return res.status(429).json({ error: 'Tente novamente em um minuto' });
  }
  rate.attempts++;
  loginRates.set(ip, rate);
  const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
  const valid = verifyPassword(password, user?.password_hash ?? dummyHash);
  if (!user || !valid) return res.status(401).json({ error: 'Credenciais inválidas' });
  const token = randomBytes(32).toString('hex');
  await pool.query('DELETE FROM sessions WHERE expires_at <= now()');
  await pool.query('INSERT INTO sessions VALUES ($1,$2,$3)', [hash(token), user.id, new Date(now + lifetime)]);
  res.cookie('atlas_session', token, { ...cookieOptions, maxAge: lifetime }).json({ email: user.email });
});
app.use('/api', async (req, res, next) => {
  if (privateMode) {
    req.user = privateOwner;
    return next();
  }
  const token = req.headers.cookie?.match(/(?:^|;\s*)atlas_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return res.status(401).json({ error: 'Entre para continuar' });
  req.sessionHash = hash(token);
  const { rows: [user] } = await pool.query(
    'SELECT users.id, email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=$1 AND expires_at>now()', [req.sessionHash]);
  if (!user) return res.status(401).json({ error: 'Sessão expirada' });
  req.user = user;
  next();
});
app.get('/api/me', (req, res) => res.json({ email: req.user.email, ...(privateMode && {privateMode}) }));
app.post('/api/logout', async (req, res) => {
  if (privateMode) return res.sendStatus(404);
  await pool.query('DELETE FROM sessions WHERE token_hash=$1', [req.sessionHash]);
  res.clearCookie('atlas_session', cookieOptions).json({ ok: true });
});
app.get('/api/github/repositories', (req, res) => res.json(allowedRepositories));
app.get('/api/projects', async (req, res) => {
  const { rows } = await pool.query('SELECT id,name,revision,updated_at FROM projects WHERE owner_id=$1 ORDER BY updated_at DESC', [req.user.id]);
  res.json(rows);
});
app.post('/api/projects', async (req, res) => {
  const { name } = nameSchema.parse(req.body);
  const { rows: [project] } = await pool.query(`
    WITH created AS (INSERT INTO projects (id,owner_id,name,graph) VALUES ($1,$2,$3,$4) RETURNING *)
    INSERT INTO project_versions (project_id,revision,actor_id,graph)
    SELECT id,revision,owner_id,graph FROM created RETURNING project_id
  `, [randomUUID(), req.user.id, name, emptyGraph]);
  res.status(201).json({ id: project.project_id, name, graph: emptyGraph, revision: 1 });
});
app.use('/api/projects/:id', async (req, res, next) => {
  const id = uuidSchema.parse(req.params.id);
  const path = req.path.toLowerCase().replace(/\/$/, '');
  const graphRequired = (!path && req.method !== 'PUT') ||
    ['/analysis', '/github/import', '/github/changes'].includes(path) || path.startsWith('/cards/');
  const columns = graphRequired ? 'id,name,graph,revision,updated_at' : 'id,name,revision,updated_at';
  const { rows: [project] } = await pool.query(
    'SELECT ' + columns + ' FROM projects WHERE id=$1 AND owner_id=$2', [id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'Projeto inexistente' });
  req.project = project;
  next();
});
app.get('/api/projects/:id', (req, res) => res.json(req.project));
async function saveGraph(req, res, graph, revision) {
  const { rows: [saved] } = await pool.query(`
    WITH changed AS (
      UPDATE projects SET graph=$3, revision=revision+1, updated_at=now()
      WHERE id=$1 AND owner_id=$2 AND revision=$4 RETURNING id,revision,graph
    )
    INSERT INTO project_versions (project_id,revision,actor_id,graph)
    SELECT id,revision,$2,graph FROM changed RETURNING revision
  `, [req.project.id, req.user.id, graph, revision]);
  if (!saved) return res.status(409).json({ error: 'O projeto mudou em outra sessão. Exporte suas alterações ou recarregue a versão atual.' });
  res.json(saved);
}
app.put('/api/projects/:id', async (req, res) => {
  const { graph, revision } = saveSchema.parse(req.body);
  await saveGraph(req, res, graph, revision);
});
app.post('/api/projects/:id/github/import', async (req, res) => {
  const { repository, revision, parentId } = z.object({
    repository: z.string(), revision: z.number().int().positive(), parentId: uuidSchema.nullable()
  }).parse(req.body);
  if (!allowedRepositories.includes(repository)) return res.status(403).json({error: 'Repositório não autorizado'});
  if (revision !== req.project.revision) return res.status(409).json({error: 'Abra a revisão atual antes de importar'});
  let snapshot;
  try { snapshot = await loadRepository(repository); }
  catch (e) {
    console.error('Falha na importação do GitHub:', e.name);
    return res.status(502).json({error: 'Não foi possível consultar a árvore Git. Confira o acesso e o limite do repositório.'});
  }
  const graph = {...req.project.graph, nodes: [...req.project.graph.nodes, ...repositoryMap(repository, snapshot, parentId)]};
  await saveGraph(req, res, saveSchema.parse({revision, graph}).graph, revision);
});
app.get('/api/projects/:id/github/changes', async (req, res) => {
  const cardId = uuidSchema.parse(req.query.card);
  const card = req.project.graph.nodes.find(node => node.id === cardId);
  const baseline = card?.source === 'repository' &&
    /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/tree\/([a-f0-9]{40})$/.exec(card.fields.Links || '');
  if (!baseline) return res.status(404).json({error: 'Selecione o quadrante raiz importado do GitHub'});
  const [, repository, commit] = baseline;
  if (!allowedRepositories.includes(repository)) return res.status(403).json({error: 'Repositório não autorizado'});
  try {
    const current = await loadRepository(repository);
    const original = current.sha === commit ? current : await loadRepository(repository, commit);
    res.json(repositoryChanges(original, current));
  } catch (e) {
    console.error('Falha na comparação do GitHub:', e.name);
    res.status(502).json({error: 'Não foi possível comparar os commits. Confira a credencial de leitura e o acesso às revisões.'});
  }
});
app.get('/api/projects/:id/analysis', (req, res) => res.json(analyze(req.project.graph)));
app.get('/api/projects/:id/versions', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT revision,created_at FROM project_versions WHERE project_id=$1 ORDER BY revision DESC LIMIT 100', [req.project.id]);
  res.json(rows);
});
async function findVersion(req, res, next) {
  const version = z.coerce.number().int().positive().max(2147483647).parse(req.params.version);
  const { rows: [snapshot] } = await pool.query(
    'SELECT revision,graph,created_at FROM project_versions WHERE project_id=$1 AND revision=$2', [req.project.id, version]);
  if (!snapshot) return res.status(404).json({ error: 'Versão inexistente' });
  req.snapshot = snapshot;
  next();
}
app.get('/api/projects/:id/versions/:version', findVersion, (req, res) => res.json(req.snapshot));
app.post('/api/projects/:id/versions/:version/restore', findVersion, async (req, res) => {
  const revision = z.object({ revision: z.number().int().positive() }).parse(req.body).revision;
  await saveGraph(req, res, req.snapshot.graph, revision);
});
app.use('/api/projects/:id/cards/:cardId/attachments', (req, res, next) => {
  const cardId = uuidSchema.parse(req.params.cardId);
  if (!req.project.graph.nodes.some(card => card.id === cardId)) return res.status(404).json({ error: 'Quadrante inexistente' });
  next();
});
const attachmentPath = '/api/projects/:id/cards/:cardId/attachments';
app.get(attachmentPath, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, name, octet_length(bytes) AS size FROM project_attachments WHERE project_id=$1 AND card_id=$2 ORDER BY created_at',
    [req.project.id, req.params.cardId]);
  res.json(rows);
});
app.post(attachmentPath, async (req, res) => {
  const { name, data } = z.object({name: z.string().trim().min(1).max(180).regex(/^[^\x00-\x1f\x7f]+$/), data: z.string().min(4).max(2800000)}).parse(req.body);
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > 2 * 1024 * 1024 || bytes.toString('base64') !== data) {
    return res.status(400).json({error: 'Anexo inválido ou acima de 2 MiB'});
  }
  const { rows: [file] } = await pool.query(
    'INSERT INTO project_attachments (id,project_id,card_id,name,bytes) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,octet_length(bytes) AS size',
    [randomUUID(), req.project.id, req.params.cardId, name, bytes]);
  res.status(201).json(file);
});
app.get(attachmentPath + '/:attachmentId', async (req, res) => {
  const { rows: [file] } = await pool.query(
    'SELECT name,bytes FROM project_attachments WHERE project_id=$1 AND card_id=$2 AND id=$3',
    [req.project.id, req.params.cardId, uuidSchema.parse(req.params.attachmentId)]);
  if (!file) return res.status(404).json({error: 'Anexo inexistente'});
  res.attachment(file.name);
  res.type('application/octet-stream').send(file.bytes);
});
const stopSync = registerSync(app, pool);
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota inexistente' }));
const frontend = fileURLToPath(new URL('../dist/', import.meta.url));
app.use(express.static(frontend));
app.get('/', (req, res) => res.sendFile(frontend + 'index.html'));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0]?.message || 'Dados inválidos' });
  if (error.status === 413) return res.status(413).json({ error: 'Este mapa excede o tamanho aceito por salvamento. Baixe o rascunho antes de sair.' });
  if (error.status && error.status < 500) return res.status(error.status).json({ error: 'Requisição inválida' });
  console.error(error.code ?? error.name);
  res.status(500).json({ error: 'Falha interna' });
});
const server = app.listen(Number(process.env.PORT || 3000), '0.0.0.0');
process.once('SIGTERM', () => { stopSync(); server.close(() => pool.end()); });
