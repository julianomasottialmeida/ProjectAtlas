import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const repoName = z.string().regex(/^[\w-]{1,100}\/[\w.-]{1,100}$/).refine(value => !value.endsWith('/.') && !value.endsWith('/..'));
export const allowedRepositories = (process.env.ATLAS_GITHUB_REPOSITORIES || '').split(',').map(repo => repo.trim()).filter(Boolean).map(repo => repoName.parse(repo));
const headers = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(process.env.ATLAS_GITHUB_READ_TOKEN && {Authorization: 'Bearer ' + process.env.ATLAS_GITHUB_READ_TOKEN})
};

export async function loadRepository(repo, reference) {
  async function read(path) {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      headers, redirect: 'error', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
    return response.json();
  }
  const metadata = await read('');
  const commit = await read('/commits/' + encodeURIComponent(reference ?? metadata.default_branch));
  const sha = commit.sha;
  const treeSha = commit.commit?.tree?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{40}$/.test(treeSha)) throw new Error('GitHub retornou uma revisão inválida');
  const result = await read('/git/trees/' + treeSha + '?recursive=1');
  if (result.truncated) throw new Error('Árvore do repositório truncada');
  const files = result.tree.filter(entry =>
    entry.type === 'blob' && /(^|\/)(?:README(?:\.[\w-]+)?|(?:package|tsconfig)\.json|(?:Dockerfile|compose\.ya?ml))$|\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|sql|md)$/i.test(entry.path)
      && !/(^|\/)(?:node_modules|vendor|fixtures|backups?|secrets?|patients?|pacientes?|prontu[aá]rios?|records?|uploads?|data|dados)(\/|$)/i.test(entry.path)
      && !/^docs\/project-atlas\//.test(entry.path));
  return {sha, branch: metadata.default_branch, paths: files.map(entry => entry.path), files: new Map(files.map(entry => [entry.path, entry.sha]))};
}

export function repositoryChanges(before, after) {
  const added = [];
  const removed = [];
  const modified = [];
  for (const [path, sha] of after.files) {
    if (!before.files.has(path)) added.push(path);
    else if (before.files.get(path) !== sha) modified.push(path);
  }
  for (const path of before.files.keys()) if (!after.files.has(path)) removed.push(path);
  return {before: before.sha, after: after.sha, added, modified, removed};
}

export function repositoryMap(repo, {sha, branch, paths}, parentId) {
  const root = {
    id: randomUUID(), title: repo, category: 'Integração', parentId, position: {x: 65, y: 65}, source: 'repository',
    fields: {Descrição: 'Árvore Git filtrada. O conteúdo dos arquivos não foi lido.', Links: 'https://github.com/' + repo + '/tree/' + sha, Branch: branch, Commit: sha}
  };
  const groups = new Map([['', {card: root, entries: [], children: 0}]]);
  for (const path of paths) {
    const segments = path.split('/').slice(0, -1);
    let directory = '';
    let group = groups.get('');
    for (const segment of segments) {
      directory += (directory ? '/' : '') + segment;
      if (!groups.has(directory)) {
        const index = group.children++;
        groups.set(directory, {card: {id: randomUUID(), title: segment, category: 'Módulo',
          parentId: group.card.id, position: {x: 45 + (index % 4) * 265, y: 65 + Math.floor(index / 4) * 125},
          source: 'repository', fields: {Pasta: directory, Commit: sha}}, entries: [], children: 0});
      }
      group = groups.get(directory);
    }
    group.entries.push(path);
  }
  return [...groups.values()].map(({card, entries}) => ({
    ...card, fields: {...card.fields, 'Arquivos relacionados': entries.join('\n')}
  }));
}
