# Continuidade em nuvem — dados fictícios

Novo alvo fictício separado do ensaio anterior e do GED real.

| Pasta | Recebidos | Confirmados fictícios | Pendentes |
|---|---:|---:|---:|
| LOTE-FICTICIO/PASTA-A | 1 | 1 | 0 |
| LOTE-FICTICIO/PASTA-B | 1 | 0 | 1 |

O processo do job boundary terminou realmente com código 73 depois de persistir o ledger remoto e antes de responder ao navegador. O job recover consultou esse ledger antes de repetir e manteve o mesmo registro fictício sem duplicação.

Checkpoint anterior à gravação: fe75fd09928becbf82241581542574075b6d622a.
Ledger persistido antes da queda: a5b749fa066d8229481c01f1be78ada908cebf8a.

Pausa restaurada entre jobs e pausa final ativada. DOC-002 permanece pendente por ausência de RG.

Limite: sessões reconstruídas em jobs separados; não foi demonstrada sessão contínua, desligamento do PC pessoal ou compatibilidade com homologação do GED real.
