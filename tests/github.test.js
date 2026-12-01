import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRepository, repositoryMap } from '../server/github.js';

test('importa árvore fixa, filtra dados e indica a proveniência', async t => {
  const sha = 'a'.repeat(40);
  const tree = 'b'.repeat(40);
  const paths = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    paths.push(url.pathname + url.search);
    assert.equal(url.origin, 'https://api.github.com');
    if (paths.length === 1) return Response.json({default_branch: 'release/stable'});
    if (paths.length === 2) return Response.json({sha, commit: {tree: {sha: tree}}});
    return Response.json({truncated: false, tree: [
      {type: 'blob', path: 'src/main.ts'},
      {type: 'blob', path: 'README.md'},
      {type: 'blob', path: '.env'},
      {type: 'blob', path: 'pacientes/demo.sql'},
      {type: 'blob', path: 'backups/current.sql'}
    ]});
  });
  const repo = 'owner/project';
  const result = await loadRepository(repo);
  assert.deepEqual(result.paths, ['src/main.ts', 'README.md']);
  assert.ok(paths[1].endsWith('/commits/release%2Fstable'));
  assert.ok(paths[2].endsWith('/git/trees/' + tree + '?recursive=1'));
  const nodes = repositoryMap(repo, result, null);
  assert.equal(nodes.length, 3);
  assert.ok(nodes.every(node => node.source === 'repository'));
  assert.equal(nodes[1].parentId, nodes[0].id);
  assert.equal(nodes[1].fields.Commit, sha);
});
