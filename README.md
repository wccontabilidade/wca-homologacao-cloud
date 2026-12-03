# wca-homologacao-cloud

Laboratório público e independente. Somente dados gerados e inteiramente fictícios.

## Limites

- Nenhuma conexão ao GED, Drive real, Replit ou API de IA externa.
- Nenhuma credencial pessoal ou documento municipal.
- Browser e programa de teste executam em GitHub Actions Linux padrão, não no PC.
- Sem agendamento recorrente, publicação de aplicação, cache, artifacts ou runner pago.
- Dependências são instaladas somente no executor efêmero cloud.
- Não é uma automação pronta para produção, nem teste de compatibilidade do GED.
- As etapas usam sessões reconstruídas; não comprovam navegador contínuo ou PC desligado.

## Etapas

1. capture: gera dois PDFs fictícios de duas páginas, envia pelo input de arquivo, renderiza os próprios bytes com PDF.js, captura PNG e bloqueia salvamento no servidor.
2. correct: depende de decisão do ChatGPT baseada nos PNGs. Registra correções ou pendência, produz novas imagens e continua sem salvar.
3. finalize: depende de aprovação vinculada ao commit de evidências, ao hash do PDF e ao hash dos campos. Salva apenas no GED fictício e concilia registros, fila e pastas.

A instrução está em pilot/instruction.json. Não autorizar etapa sem conferir as evidências correspondentes.

As evidências ficam na branch evidencias-homologacao, em latest/ e runs/<run-id>-<attempt>/.
Os relatórios identificam cada arquivo, pasta, pendência, correção e resultado. O relatório do GED é explicitamente simulado.

## Verificações

- Pausa bloqueia upload no servidor.
- Reenvio idêntico não duplica a fila.
- Salvar prematuramente é recusado.
- Aprovação perde validade se PDF, campos ou versão das evidências mudarem.
- Nova tentativa de salvar confirmado não duplica registro fictício.
- Recebidos = confirmados fictícios + pendentes + aguardando revisão.
- Browser permite requisições apenas ao servidor 127.0.0.1 do job.
