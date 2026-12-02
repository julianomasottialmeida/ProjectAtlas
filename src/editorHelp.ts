export const relationHelp: Record<string, string> = {
  'Depende de': 'A origem precisa do destino para funcionar. Ex.: Emitir nota depende de Validar pagamento.',
  Alimenta: 'A origem entrega dados ao destino. Ex.: Cadastro de clientes alimenta o Relatório de vendas.',
  Executa: 'A origem realiza a ação do destino. Ex.: A rotina noturna executa a Cópia de segurança.',
  Valida: 'A origem confere se o destino atende a uma condição. Ex.: Conferir cadastro valida o CPF informado.',
  Contém: 'O destino é uma parte da origem. Ex.: Cadastro contém a Tela de endereço.',
  Consulta: 'A origem lê informações do destino. Ex.: Fechar pedido consulta o Estoque.',
  Atualiza: 'A origem grava ou altera dados no destino. Ex.: Confirmar entrega atualiza o Status do pedido.',
  Calcula: 'A origem produz o valor mostrado no destino. Ex.: Calcular compra calcula o Total do pedido.',
  Aciona: 'A origem dá início ao destino. Ex.: Clicar em Enviar aciona a Aprovação.',
  Substitui: 'A origem passa a ocupar o lugar do destino. Ex.: Novo formulário substitui o Formulário antigo.',
  'Comunica-se com': 'A origem troca informações com o destino. Ex.: Loja comunica-se com o Sistema de pagamento.'
};

export const categoryHelp: Record<string, string> = {
  Projeto: 'Um trabalho completo que reúne várias etapas ou áreas.',
  Módulo: 'Uma parte do projeto que agrupa funções relacionadas, como Estoque.',
  Funcionalidade: 'Algo que a pessoa consegue fazer no sistema, como Emitir nota.',
  Tela: 'Uma página ou janela que a pessoa vê, como a Tela de cadastro.',
  Botão: 'Um controle que dispara uma ação, como Salvar cadastro.',
  Componente: 'Uma peça reutilizável de uma tela, como um seletor de datas.',
  Processo: 'Uma etapa de trabalho, como Conferir pedido.',
  Decisão: 'Uma pergunta que divide o fluxo. Ex.: Pagamento aprovado? Use as conexões para indicar Sim e Não.',
  'Regra de negócio': 'Uma regra do trabalho que o fluxo deve respeitar. Ex.: Só pode aprovar pedidos com estoque.',
  'Banco de dados': 'Onde o sistema guarda informações, como o banco de pedidos.',
  'Campo de dados': 'Uma informação específica que entra ou sai do fluxo, como o número do pedido.',
  API: 'Um ponto de comunicação que outro sistema pode chamar.',
  Integração: 'Uma ligação entre sistemas, como enviar um pedido ao serviço de entregas.',
  Automação: 'Uma ação que acontece sozinha após um evento ou em um horário programado.',
  Bug: 'Um comportamento que saiu diferente do esperado.',
  Melhoria: 'Uma mudança desejada em algo que já existe.',
  Tarefa: 'Um trabalho a fazer, como revisar os dados de cadastro.',
  Indicador: 'Um número usado para acompanhar resultados, como o tempo até a entrega.',
  Documento: 'Um arquivo ou material usado ou produzido no fluxo, como um comprovante.',
  Anotação: 'Um lembrete ou uma explicação livre no mapa.'
};

export const originHelp = {
  user: 'Você criou este quadrante. Esta é a opção padrão para o que você escreve.',
  repository: 'A informação veio de uma importação do GitHub.',
  ai: 'A informação foi proposta por uma IA e pode ser revisada por você.'
};

export const fieldHelp: Record<string, string> = {
  Descrição: 'Resuma o que acontece nesta etapa em uma frase.',
  Objetivo: 'Explique por que esta etapa existe. Ex.: Evitar enviar pedidos sem pagamento.',
  'Funcionamento atual': 'Se o fluxo já existe, registre como a etapa é feita hoje. Ex.: A equipe confere o pagamento manualmente.',
  'Funcionamento esperado': 'Se você está planejando ou pedindo para montar o fluxo, descreva como a etapa deve funcionar. Ex.: O sistema confere o pagamento automaticamente.',
  'Regras de negócio': 'Registre as condições do trabalho. Ex.: Só separar pedidos que já foram pagos.',
  Fórmulas: 'Anote como calcular um valor. Ex.: Total = itens + frete − desconto.',
  'Entradas e saídas': 'Diga o que chega e o que sai da etapa. Ex.: Entra um pedido pago. Sai a ordem de separação.',
  Validações: 'Diga o que precisa ser conferido. Ex.: O endereço tem CEP válido?',
  Exceções: 'Diga o que fazer quando a etapa não segue o caminho normal. Ex.: Se o CEP for inválido, pedir correção.',
  Requisitos: 'Liste o que precisa existir para a etapa funcionar.',
  'Critérios de aceitação': 'Descreva como verificar que a etapa funciona. Ex.: Um pedido sem pagamento não pode ir para a separação.',
  Dependências: 'Anote o que precisa estar disponível antes da etapa começar.',
  'Arquivos relacionados': 'Indique arquivos do projeto que ajudam a localizar esta etapa.',
  'Funções relacionadas': 'Indique funções do código ligadas a esta etapa.',
  'APIs relacionadas': 'Indique os serviços ou endpoints que a etapa usa.',
  'Tabelas do banco de dados': 'Indique as tabelas que a etapa lê ou atualiza.',
  Status: 'Anote em que ponto o trabalho está, como planejado, em andamento ou concluído.',
  Prioridade: 'Indique o que merece atenção primeiro.',
  'Problemas identificados': 'Registre o que está dando errado no fluxo atual.',
  'Melhorias desejadas': 'Registre as mudanças que você quer fazer no fluxo.',
  Checklist: 'Liste passos ou verificações que precisam ser concluídos.',
  Comentários: 'Acrescente observações para quem vai revisar o mapa.',
  Imagens: 'Indique ou descreva imagens que ajudam a entender a etapa.',
  Anexos: 'Anote referências a arquivos. Use Arquivos anexados para enviar um arquivo.',
  Links: 'Cole endereços de páginas úteis para entender a etapa.',
  'Trechos de código': 'Cole um trecho que ajuda a explicar como a etapa é feita.'
};
