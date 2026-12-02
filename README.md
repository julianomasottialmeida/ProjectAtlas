# ProjectAtlas

Espaço visual privado para modelar software. Organize projetos em mapas de quadrantes, descreva as regras de negócio, visualize dependências e exporte contexto estruturado para outras ferramentas.

## Recursos

- Canvas com mapas internos, criação e movimentação de quadrantes, zoom, minimapa e conexões direcionais ou bidirecionais.
- Propriedades estruturadas e campos personalizados por quadrante. Categorias personalizadas por projeto.
- Sessões autenticadas, isolamento por proprietário, salvamento automático no PostgreSQL, revisões, comparação e restauração.
- Busca no projeto, temas claro e escuro e navegação adaptada a telas pequenas.
- Exportação JSON, Markdown, Mermaid, SVG, PNG, PDF e ZIP. Os formatos visuais mostram o mapa aberto ou o escopo visual escolhido.
- Anexos protegidos de até 2 MiB e análise de dependências.
- Importação de metadados da árvore Git, sincronização opcional do layout com repositórios autorizados e MCP de leitura limitado a um projeto.

Os projetos, as revisões e os anexos ficam no PostgreSQL da instalação. O navegador guarda um rascunho local enquanto há salvamentos pendentes. Use **Histórico de versões → Comparar** para destacar mudanças no canvas e baixar o antes e o depois. Em mapas importados, selecione o quadrante raiz e abra **GitHub** para comparar os arquivos do commit original com o branch atual. A exportação ZIP inclui contexto em `docs/project-atlas/` para revisão antes de compartilhar com outro chat ou versionar.

O canvas não tem uma cota fixa de quadrantes ou conexões. Cada salvamento aceita até 24 MiB de JSON. A capacidade prática depende da memória e do tamanho do mapa. Para diagramas extensos, distribua os quadrantes em mapas internos.

## Desenvolvimento

Use Node.js 24 e PostgreSQL 16. No checkout existente, instale com `npm ci`. Configure `DATABASE_URL` para um banco de desenvolvimento vazio, `ATLAS_ADMIN_EMAIL` e `ATLAS_ADMIN_PASSWORD` para a conta inicial, e `COOKIE_SECURE=false` para HTTP em loopback. A senha inicial deve ter pelo menos 12 caracteres. Cada endereço configurado cria sua conta apenas uma vez.

Em terminais separados, execute `npm run server` e `npm run dev`. Abra a origem servida pelo Vite. A API documenta os endpoints em `/api/openapi.json`. Execute `npm test`, `npm run build` e, com um banco exclusivo de teste, `npm run test:integration`.

No Codex Cloud, `bash scripts/cloud-dev.sh` prepara um PostgreSQL de desenvolvimento isolado e inicia a aplicação compilada. As credenciais descartáveis ficam em `/workspace/scratch` e o script indica o caminho.

Consulte [arquitetura](ARCHITECTURE.md), [implantação](DEPLOY.md), [mudanças](CHANGELOG.md) e [próximas etapas](ROADMAP.md).

Em instalações privadas, o modo opcional sem login abre o workspace da conta proprietária configurada. Veja os requisitos de rede no [guia de implantação](DEPLOY.md#workspace-sem-login).
