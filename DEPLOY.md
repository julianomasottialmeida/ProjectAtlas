# Implantação no Umbrel com Portainer

## Preparar a imagem

A tag Git `v0.1.0` dispara a CI e a publicação da imagem `ghcr.io/julianomasottialmeida/projectatlas:0.1.0` para amd64 e arm64. Confirme o sucesso de **Validate and release** e a existência da tag no GHCR antes de implantá-la. Para pacotes privados, configure o registry no Portainer com credencial de leitura com escopo para o pacote.

## Criar a stack

No Portainer, crie uma stack independente **ProjectAtlas** com [compose.yaml](compose.yaml) do commit da versão. Preencha as variáveis de [.env.example](.env.example) nos campos protegidos da stack. Gere senhas independentes para o PostgreSQL e a conta inicial. Use uma tag explícita ou digest em `ATLAS_IMAGE`. A senha administrativa fornecida no bootstrap não sobrescreve uma conta existente.

Use HTTPS privado e mantenha `COOKIE_SECURE=true`. A porta padrão 3020 escuta somente em loopback no host. Configure o proxy HTTPS do servidor ou Tailscale Serve para esse destino e restrinja o acesso pela ACL da tailnet. Mantenha o Portainer e o MCP de administração na rede privada. Banco e anexos usam o volume da stack, e a porta do banco fica na rede interna.

Para importar árvores GitHub, configure a lista autorizada `ATLAS_GITHUB_REPOSITORIES` como nomes `dono/repositório` separados por vírgula. Para repositórios privados, use `ATLAS_GITHUB_READ_TOKEN` com acesso de metadados e conteúdo em leitura somente aos repositórios autorizados. O importador lê a árvore Git, sem baixar conteúdo. Deixe a lista vazia até autorizar os repositórios.

Para sincronizar layout, inclua os destinos privados também em `ATLAS_GITHUB_SYNC_REPOSITORIES` e use `ATLAS_GITHUB_WRITE_TOKEN` com Contents em escrita somente nesses repositórios. Na aplicação, salve a configuração GitHub de cada projeto, escolha modo manual ou intervalo e verifique o estado da primeira execução. O destino é o arquivo `docs/project-atlas/project.json` no branch padrão. As regras de proteção de branch continuam valendo. Para um branch com PR obrigatório, use a exportação ZIP em uma alteração revisada. Se houver conflito, preserve a edição externa em uma branch ou cópia e restaure a versão anterior do arquivo antes de usar **Sincronizar agora**. Se o arquivo existia antes da primeira sincronização, mova-o por uma alteração revisada antes da primeira gravação.

O MCP **do ProjectAtlas** é opcional e diferente do MCP de administração do Umbrel. Configure `ATLAS_MCP_PROJECT_ID` e um `ATLAS_MCP_TOKEN` aleatório de pelo menos 32 caracteres. Registre `https://<host-privado>/mcp` no cliente com o bearer token vindo de um secret. As ferramentas aceitam apenas leitura do projeto configurado.

## Verificar e atualizar

1. Aguarde as verificações de saúde do banco e da aplicação. Consulte `/api/health` pela URL privada.
2. Entre, crie um projeto e salve um quadrante de validação. Reinicie somente a stack do ProjectAtlas. Confirme que o quadrante reabre.
3. Antes de atualizar, registre a imagem ativa e confirme um backup recente. Altere `ATLAS_IMAGE` para a próxima versão fixa e atualize somente esta stack.
4. Em rollback, use a imagem anterior se o esquema for compatível. Para mudanças incompatíveis, valide o backup em uma stack isolada e recupere os dados antes de redirecionar o tráfego.

## Backup e recuperação

Com o ambiente da stack disponível ao cliente Compose no servidor, execute `scripts/backup.sh /caminho/protegido/atlas-AAAA-MM-DD.dump`. Agende a execução no servidor, armazene cópias cifradas em outro volume ou destino e verifique periodicamente um restore. Em Portainer, também é possível executar `pg_dump -U atlas -d atlas -Fc` no container do banco, redirecionando o arquivo para um armazenamento seguro fora do container.

Para ensaiar a restauração, provisione um banco separado e vazio na mesma versão do PostgreSQL. Aplique `pg_restore --exit-on-error -U atlas -d atlas` alimentando o dump, inicie a aplicação de teste sobre esse banco e valide login, projetos, revisões e anexos. Preserve o volume de produção durante o ensaio.
