# Arquitetura

React e TypeScript compõem o editor sobre XYFlow. Vite gera o frontend estático, servido pelo mesmo processo Express da API em produção. PostgreSQL armazena usuários, sessões, projetos, versões e arquivos.

Um quadrante é identificado por UUID, com posição relativa ao seu mapa, referência ao mapa pai, categoria, origem e campos textuais. Uma conexão registra os UUIDs de origem e destino, direção e semântica. Mapas internos projetam os filhos do quadrante. Conexões entre mapas são preservadas nos dados e no contexto estruturado. Só aparecem no canvas quando os dois nós estão no mapa aberto.

A API restringe cada projeto ao proprietário. Senhas são derivadas com scrypt e sal aleatório. Sessões armazenam o hash do token emitido em cookie HttpOnly. Escritas usam a revisão esperada e registram o snapshot anterior como parte do histórico. Restauração cria uma revisão nova. Anexos usam downloads autenticados e são incluídos nos backups do banco. Ao excluir um quadrante, seus anexos ficam acessíveis novamente se ele voltar em uma restauração.

A importação usa a API do GitHub para ler a árvore Git a partir de um commit fixo. Cada pasta vira um mapa interno, com os arquivos diretamente contidos nela e a revisão de origem. A comparação usa caminhos e hashes de arquivos entre commits. Os destinos são cadastrados pelo operador em `ATLAS_GITHUB_REPOSITORIES`. O MCP opcional usa credencial independente, concede somente leitura a um único UUID e aceita Streamable HTTP com respostas JSON.

O editor mostra apenas os elementos visíveis do mapa. A análise de dependências usa uma pilha iterativa e relata até 100 ciclos encontrados. O editor guarda rascunhos no IndexedDB enquanto envia cada revisão. Só oferece recuperação direta quando a revisão de origem ainda coincide com a do servidor. Em conflito, é possível baixar o rascunho.

A sincronização grava uma projeção estrutural em `docs/project-atlas/project.json` no branch padrão. Omite títulos, textos, campos, nomes de categorias personalizadas e anexos. Cada destino pertence a um projeto, e a API verifica o SHA do arquivo anterior antes de atualizar. O agendador usa bloqueio na linha de configuração e intervalos persistentes. Edições externas inesperadas suspendem o agendamento. A ação manual pode retomar a sincronização após a restauração do arquivo gerado.
