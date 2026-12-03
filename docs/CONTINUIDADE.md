# Preparação de continuidade — somente dados fictícios

Arquivos preparados sem executar código ou testes no PC. Publicar estes arquivos no repositório público isolado `wccontabilidade/wca-homologacao-cloud`, branch `teste-continuidade`.

Mapeamento: `continuity/*` e `.github/workflows/continuidade.yml` mantêm os mesmos caminhos relativos. Aplicar também a alteração mínima descrita em `SERVER_HOOK_PATCH.md` em `pilot/server.mjs` nessa branch.

O workflow antigo aceita apenas main. O novo aceita apenas teste-continuidade; portanto os ensaios ficam separados.

## Cenário

O novo alvo é um GED inteiramente fictício de continuidade, inicialmente vazio. Reaproveita os mesmos PDFs fictícios já vistos e corrigidos pelo ChatGPT no snapshot `dded6cc30ecd6fd18fef3fff431dcca0f9fdd229`; não altera esse snapshot. DOC-001 volta a rascunho aprovado apenas nesse novo sandbox; DOC-002 continua pendente por ausência de RG.

Três jobs GitHub-hosted Linux padrão, dependentes, sem agendamento, artifacts, cache, publicação de app ou aquisição de serviços:

1. pause: inicializa ledger vazio e publica checkpoint central pausado, em commits separados. Upload e gravação são recusados com 423.
2. boundary: novo job restaura pausa e comprova bloqueio. Retoma explicitamente, publica checkpoint `result_uncertain` antes da requisição, persiste o novo registro em `ledger.json` cloud e termina realmente o processo Node com código 73 antes de responder ao navegador. O shell só aceita exatamente 73 como resultado esperado.
3. recover: terceiro job consulta o ledger cloud antes de qualquer repetição. Confere ID, PDF, campos e encadeamento de commits; reconcilia o checkpoint incerto; testa replay idempotente sem novo registro, mantém pendência, captura os PDFs reais recebidos e encerra com pausa durável.

Evidências em branch `evidencias-continuidade`: checkpoint.json, ledger.json, proof.json, REPORT.md e quatro PNGs. O token efêmero fica apenas no backend do job, não é enviado ao browser nem gravado em controles.

Todos os pedidos do browser ficam limitados a 127.0.0.1 do próprio job. Nenhum acesso ao domínio wcatech.com.br, Drive real, produção ou API de IA externa.

O ensaio prova continuidade de estado entre jobs com sessões reconstruídas e recuperação após término do processo no limite controlado. Não prova sessão contínua, PC pessoal desligado ou compatibilidade com um GED real em homologação.

Um cenário que já existe não é apagado ou reiniciado automaticamente. Falha exige inspeção dos commits atuais antes de nova tentativa.
