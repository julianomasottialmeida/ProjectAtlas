# Instruções para agentes do ProjectAtlas

- Trabalhe no checkout existente do Codex Cloud. Cada tarefa tem ambiente isolado. Crie worktree somente quando o usuário solicitar.
- O GitHub é a origem de código e documentação. O PostgreSQL é a origem dos mapas, revisões e anexos.
- Consulte README.md, ARCHITECTURE.md, DEPLOY.md e ROADMAP.md antes de mudanças de arquitetura ou implantação.
- Preserve alterações existentes e o arquivo de lock. Rode `npm test`, `npm run build` e os testes de integração com um banco PostgreSQL exclusivo.
- A API usa revisão otimista e grava o snapshot na mesma operação da atualização. Preserve o isolamento por proprietário e o histórico ao adicionar rotas.
- Nunca registre ou versione segredos, tokens, dados pessoais, arquivos de pacientes ou backups. Evite carregar dados de produção no Cloud.
- Integrações com repositórios de terceiros precisam do escopo explícito do usuário. Preserve outros aplicativos e stacks no Umbrel.
- Diferencie testes no Cloud, publicação no GHCR e implantação verificada no Umbrel. Documente decisões em arquivos e commits.
