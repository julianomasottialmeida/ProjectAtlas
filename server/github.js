import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const repoName = z.string().regex(/^[\w-]{1,100}\/[\w.-]{1,100}$/).refine(value => !value.endsWith('/.') && !value.endsWith('/..'));
export const allowedRepositories = (process.env.ATLAS_GITHUB_REPOSITORIES || '').split(',').map(repo => repo.trim()).filter(Boolean).map(repo => repoName.parse(repo));
const headers = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(process.env.ATLAS_GITHUB_READ_TOKEN && {Authorization: 'Bearer ' + process.env.ATLAS_GITHUB_READ_TOKEN})
};

export async function loadRepository(repo) {
  async function read(path) {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      headers, redirect: 'error', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
    return response.json();
  }
  const metadata = await read('');
  const commit = await read('/commits/' + encodeURIComponent(metadata.default_branch));
  const sha = commit.sha;
  const treeSha = commit.commit?.tree?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{40}$/.test(treeSha)) throw new Error('GitHub retornou uma revisão inválida');
  const result = await read('/git/trees/' + treeSha + '?recursive=1');
  if (result.truncated) throw new Error('Árvore do repositório truncada');
  return {sha, branch: metadata.default_branch, paths: result.tree.filter(entry =>
    entry.type === 'blob' && /(^|\/)(?:README(?:\.[\w-]+)?|(?:package|tsconfig)\.json|(?:Dockerfile|compose\.ya?ml))$|\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|sql|md)$/i.test(entry.path)
      && !/(^|\/)(?:node_modules|vendor|fixtures|backups?|secrets?|patients?|pacientes?|prontu[aá]rios?|records?|uploads?|data|dados)(\/|$)/i.test(entry.path)
  ).map(entry => entry.path)};
}

export function repositoryMap(repo, {sha, branch, paths}, parentId) {
  const root = {
    id: randomUUID(), title: repo, category: 'Integração', parentId, position: {x: 65, y: 65}, source: 'repository',
    fields: {Descrição: 'Árvore Git filtrada. O conteúdo dos arquivos não foi lido.', Links: 'https://github.com/' + repo + '/tree/' + sha, Branch: branch, Commit: sha}
  };
  const groups = new Map();
  for (const path of paths) {
    const group = path.includes('/') ? path.split('/')[0] : 'Raiz';
    const entries = groups.get(group) ?? [];
    if (entries.length < 100) entries.push(path);
    groups.set(group, entries);
  }
  const nodes = [root];
  for (const [index, [group, entries]] of [...groups].slice(0, 60).entries()) {
    nodes.push({id: randomUUID(), title: group.slice(0, 160), category: 'Módulo', parentId: root.id,
      position: {x: 45 + (index % 4) * 265, y: 65 + Math.floor(index / 4) * 125}, source: 'repository',
      fields: {'Arquivos relacionados': entries.join('\n').slice(0, 20000), Commit: sha}});
  }
  return nodes;
}
