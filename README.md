# Recepção de evidências fictícias do Replit

**Status: RECEPÇÃO AINDA NÃO TESTADA. Nenhum PNG recebido.**

Esta área foi preparada pelo controlador ChatGPT em 03/12/2026 para o projeto Replit separado `d1f8fa28-3d7b-4de4-93d6-33d6fd16671a`. Sua existência não prova que o Replit esteja conectado ao GitHub ou que consiga publicar imagens.

## Escopo permitido

Somente capturas PNG da aplicação de ensaio com documentos, órgãos e usuários inteiramente fictícios, acompanhadas de hashes, manifesto e relatório. A captura deve mostrar a aplicação testada, não o editor do Replit, dados de conta ou telas de autenticação.

É proibido colocar aqui código privado, credenciais, cookies, tokens, variáveis de ambiente, dumps, bancos, backups, PDFs do acervo ou dados reais de qualquer município ou pessoa.

## Caminhos esperados por execução

- `runs/<id-unico>/images/<documento-ficticio>-pagina-<n>.png`
- `runs/<id-unico>/manifest.json`: origem do ensaio, instante UTC, etapa, páginas, hashes SHA-256 e nomes das imagens; nunca segredos.
- `runs/<id-unico>/REPORT.md`: resultado observado, pendências e limites reais da conferência.

Usar uma pasta nova e identificada a cada execução; preservar as evidências anteriores. Não escrever em main nem nas outras branches. Não adicionar workflows, scripts executáveis ou agendamentos nesta área.

## Critério de validação do canal

O canal só poderá ser declarado validado depois de um PNG fictício real ser publicado pelo projeto Replit, relido pelo conector GitHub e entregue como imagem ao ChatGPT. Até isso ocorrer, o acesso de escrita pelo Replit e a recepção de imagens continuam pendentes.

Este commit preparou apenas o destino; não alterou o projeto Replit, o painel ou o GED, nem executou qualquer teste.
