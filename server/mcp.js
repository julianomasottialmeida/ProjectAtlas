import { createHash, timingSafeEqual } from 'node:crypto';
import { analyze, uuidSchema } from './model.js';

const digest = value => createHash('sha256').update(value).digest();

export function registerMcp(app, pool, {token, projectId}) {
  if (!token && !projectId) return;
  if (!token || token.length < 32 || !uuidSchema.safeParse(projectId).success) {
    throw new Error('Configure ATLAS_MCP_TOKEN com pelo menos 32 caracteres e ATLAS_MCP_PROJECT_ID com um UUID');
  }
  const expected = digest('Bearer ' + token);
  const tools = [
    {name: 'get_project', description: 'Ler o projeto Atlas autorizado, incluindo quadrantes, propriedades e conexões.'},
    {name: 'analyze_project', description: 'Ler dependências circulares, quadrantes desconectados e funcionalidades incompletas.'}
  ].map(tool => ({...tool, inputSchema: {type: 'object', properties: {}, additionalProperties: false}}));
  const supported = ['2025-03-26', '2025-06-18', '2025-11-25'];
  app.all('/mcp', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!timingSafeEqual(digest(req.get('Authorization') || ''), expected)) {
      return res.set('WWW-Authenticate', 'Bearer').status(401).json({error: 'Token necessário'});
    }
    if (req.get('Origin')) return res.status(403).json({error: 'Origem de navegador não autorizada'});
    if (req.method !== 'POST') return res.set('Allow', 'POST').sendStatus(405);
    const protocol = req.get('MCP-Protocol-Version');
    if (protocol && !supported.includes(protocol)) return res.status(400).json({error: 'Versão MCP incompatível'});
    next();
  });
  app.post('/mcp', async (req, res) => {
    const message = req.body;
    const id = message?.id ?? null;
    const reply = result => res.json({jsonrpc: '2.0', id, result});
    const fail = (code, message) => res.json({jsonrpc: '2.0', id, error: {code, message}});
    if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') return fail(-32600, 'Requisição inválida');
    if (!Object.hasOwn(message, 'id')) return res.sendStatus(202);
    if (message.method === 'initialize') {
      const version = message.params?.protocolVersion;
      return reply({protocolVersion: supported.includes(version) ? version : supported.at(-1), capabilities: {tools: {}},
        serverInfo: {name: 'projectatlas', version: '0.1.0'}});
    }
    if (message.method === 'ping') return reply({});
    if (message.method === 'tools/list') return reply({tools});
    if (message.method !== 'tools/call') return fail(-32601, 'Método inexistente');
    const name = message.params?.name;
    if (!tools.some(tool => tool.name === name)) return fail(-32602, 'Ferramenta inexistente');
    const {rows: [project]} = await pool.query('SELECT id,name,graph,revision FROM projects WHERE id=$1', [projectId]);
    if (!project) return reply({isError: true, content: [{type: 'text', text: 'Projeto autorizado inexistente'}]});
    const result = name === 'get_project' ? project : analyze(project.graph);
    return reply({content: [{type: 'text', text: JSON.stringify(result)}]});
  });
}
