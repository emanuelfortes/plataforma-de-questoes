# Plano do projeto

Roteiro de implementação. Cada fase tem tarefas com critério de pronto.
No Claude Code, use `/proxima-tarefa` para ele pegar a próxima tarefa aberta, implementar e marcar aqui.

Legenda: `[x]` feito, `[ ]` a fazer.

---

## Fase 0: Contas e serviços (você faz, uma vez)

Todos com plano gratuito. Limites mudam: confira as páginas de preço antes de crescer.

- [x] **GitHub:** crie o repositório e suba este projeto.
  ```bash
  git init && git add . && git commit -m "Projeto base" && git branch -M main
  git remote add origin git@github.com:SEU_USUARIO/plataforma-questoes.git && git push -u origin main
  ```
- [x] **Turso (banco):** crie a conta e o banco.
  ```bash
  curl -sSfL https://get.tur.so/install.sh | bash   # instala a CLI (macOS/Linux; no Windows use WSL)
  turso auth signup
  turso db locations                                 # escolha a região mais próxima do Brasil
  turso db create plataforma-questoes --location <regiao>
  turso db show plataforma-questoes --url            # vai em TURSO_DATABASE_URL
  turso db tokens create plataforma-questoes         # vai em TURSO_AUTH_TOKEN
  ```
  Plano grátis: 5 GB de armazenamento, 500 milhões de linhas lidas e 10 milhões de linhas escritas por mês.
- [x] **Segredo do Better Auth:** `openssl rand -base64 32` e coloque em `BETTER_AUTH_SECRET`.
- [x] **`.env.local`:** copie `.env.example`, preencha, rode `npm run db:push` contra o Turso.
- [x] **Vercel:** importe o repositório, cadastre as 4 variáveis de ambiente (com `BETTER_AUTH_URL` = URL de produção) e faça o deploy.
  Em Settings > Functions, escolha a região mais próxima do banco.
  Atenção: o plano Hobby da Vercel é para uso não comercial. Se for cobrar dos alunos, veja a Fase 8.

---

## Fase 1: Base (entregue)

- [x] Next.js 16 + TypeScript + Tailwind v4 + Drizzle + Turso + Better Auth
- [x] Schema: conteúdo, estudo (respostas, status, revisões FSRS), auth
- [x] Cadastro, login, logout e proteção das páginas
- [x] Questões: filtros por disciplina, assunto e 4 status com contagem; paginação por cursor
- [x] Resolver questão: gabarito e comentário só depois de responder; ícone de status atualiza
- [x] Flashcards: sessão com vencidos + novos, virar card, 4 notas (FSRS)
- [x] Desempenho: hoje, ontem, 7, 15 e 30 dias (acertos, erros, %), gráfico diário, tabela por disciplina
- [x] Importação JSONL em streaming com validação Zod, log de erros e reimportação idempotente
- [x] Gerador de dados de exemplo e simulador de respostas

---

## Fase 2: Conteúdo real e teste de carga

- [ ] **2.1 Teste de carga com 1 milhão.** `npm run exemplo -- --questoes 1000000 --flashcards 50000 --saida data/carga.jsonl` e importe num banco Turso de teste.
  Pronto quando: importação concluída, tamanho medido (`turso db show`), páginas de questões respondendo em menos de 300 ms com e sem filtros.
- [ ] **2.2 Conversor do seu banco atual para JSONL.** Script em `scripts/converter-<origem>.ts` que lê sua fonte (CSV, JSON, outro banco) e gera o formato de `docs/FORMATO-QUESTOES.md`.
  Pronto quando: `npm run importar` aceita o arquivo gerado com 0 inválidas (ou com as inválidas explicadas).
- [x] **2.3 Importação real em produção.** Em 30/10/2026 a produção tem 10.929 questões (cerca de 14% de certo ou errado).
- [x] **2.5 Taxonomia e textos legais.** `data/taxonomia.json` (`scripts/taxonomia/montar-taxonomia.ts`): 14 disciplinas, 162 tópicos, metas por concurso e formato (IDECAN A a D para PCCE e GMF, Vunesp A a E para CFO). Leis federais em `data/leis/` (`scripts/leis/baixar-leis.ts`).
- [x] **2.6 Piloto de 200 questões por IA (subagentes, sem API).** Prompts em `prompts/gerador.md` e `prompts/auditor.md`; orquestração em `scripts/questoes/piloto.ts` (progresso em `data/geradas/progresso.json`, retomável); fechamento em `scripts/questoes/finalizar.ts` (embaralha, equilibra gabaritos, deduplica, importa em `questoes_revisao` e gera `data/piloto/revisao.html`). O mesmo fluxo pela API (Batches) está pronto em `scripts/questoes/api-lotes.ts`, não executado.
- [x] **2.6b Correções do piloto (revisão do professor).** Checagem em código do tamanho das alternativas (correta até 25% acima da média das erradas; mais longa em no máximo 4 de 10 por lote); recortes de lei com artigos conexos (`scripts/taxonomia/montar-taxonomia.ts`); dispositivos com ressalva obrigatória em `data/dispositivos-sensiveis.json`; `data/jurisprudencia.json` (vazio, o professor preenche); reprocessamento das questões afetadas em `scripts/questoes/ajustes.ts` (progresso em `data/geradas/ajustes.json`). Resultado: a correta é a mais longa em 18% (era 53%).
- [x] **2.7 Revisão humana e aprovação.** `/admin/revisao`: fila por situação, tópico e parecer do auditor; aprovar, editar e aprovar, rejeitar com motivo, aprovar em lote as validadas da página. Aprovar copia para `questoes` (com contagens, banca "Inédita (estilo ...)" e comentário montado com análise, fundamentos e destaques).
  Antes da produção (não feito): `db:push` no Turso (tabela `questoes_revisao` nova e colunas novas em `questoes`: origem, topico_taxonomia, subtopico, lei_referencia) e `npx tsx scripts/questoes/finalizar.ts --producao`.
- [x] **2.9 Produção automática.** `/gerar-lote` (`.claude/commands/gerar-lote.md`) + `scripts/questoes/producao.ts`: escolhe o tópico por meta restante, gera 10 questões e ~3 flashcards por lote, dois auditores independentes, checagens em código, deduplicação entre lotes, importa no local.db e aprova sozinho o que os dois validaram sem nenhum alerta. Reportar erro (aluno) tira o item do ar. Noite: `rodar-noite.ps1` (Agendador às 23h, `agendar-noite.ps1`), relatório em `data/relatorios/` e aviso pelo ntfy.
  Produção (Turso), quando liberar: `ALTER TABLE questoes ADD COLUMN suspensa integer DEFAULT false NOT NULL` e o mesmo em `flashcards` ANTES do `db:push` (o drizzle-kit quer recriar as tabelas), depois `db:push` para as tabelas novas.
  Pistas (checadas em código): correta entre 80% e 125% da média das erradas; por lote de 10, correta mais longa no máximo 3 vezes, mais curta no máximo 3, termo absoluto só nas erradas no máximo 2. Tema jurídico sem texto legal vai sempre para a fila manual. Métricas no relatório da noite. `producao.ts reabrir <lote>` reprocessa um lote concluído.
- [x] **2.10 Envio das aprovadas para o Turso.** Feito em 19/10 (`scripts/publicacao/publicar.ts`, com backup antes em `data/backups/`).
- [ ] **2.8 Geração completa (~20 mil).** Definir trechos das leis grandes ainda inteiras (CPM, ECA, CTB, Licitações, Código Eleitoral, Lei Geral do Esporte), baixar as 6 leis estaduais e municipais, o professor conferir `data/dispositivos-sensiveis.json` e preencher `data/jurisprudencia.json`.
- [ ] **2.4 Orçamento de cota.** Anotar quanto a importação consumiu de linhas escritas no painel do Turso. A cota mensal é de 10 milhões: importar 1 milhão de uma vez cabe, mas evite reimportar tudo várias vezes no mesmo mês.

---

## Fase 3: Experiência de questões

- [x] **3.0 Tela Estudar e organização do conteúdo.** Início em `/estudar`: questões ou flashcards, matéria e área (opcional). O aluno não escolhe nível: as questões vêm embaralhadas (coluna `ordem` sorteada na importação e ponto de partida sorteado por sessão). Matérias e áreas criadas na importação, com nomes equivalentes unidos (`chaveNome`) e nomes preferidos em `data/catalogo.json`, nível `facil`/`medio`/`dificil`, `id` opcional com impressão digital do conteúdo (não duplica), `--verificar` na importação e prompt de IA em `docs/PROMPT-GERAR-QUESTOES.md`.

- [ ] **3.1 Filtros por banca e ano.** Colunas já existem. Adicionar selects, índices compostos e contagens (`q:b:<banca>` etc.) se for exibir totais.
- [ ] **3.2 Busca por texto (FTS5).** Tabela virtual `questoes_fts` com `enunciado`, populada na importação; campo de busca na listagem.
  Pronto quando: busca em 1 milhão retorna em menos de 300 ms. Cuidado: o índice FTS ocupa espaço (medir).
- [ ] **3.3 Página de uma questão** `/questoes/[id]` (link compartilhável) e navegação anterior/próxima.
- [ ] **3.4 Atualizar contagens dos chips após responder** sem perder o feedback da questão (atualização otimista no cliente).
- [ ] **3.5 Formatação rica no enunciado:** Markdown, tabelas, fórmulas (KaTeX) e imagens. Imagens em armazenamento de objetos (Cloudflare R2 tem plano grátis), só a URL no banco.
- [ ] **3.6 Favoritar e anotações por questão** (tabelas `favoritos` e `anotacoes`, filtro "Favoritas"). Pode aproveitar a mesma tabela dos grifos do Vade Mecum (9.4).
- [ ] **3.7 Caderno de erros:** atalho que abre o filtro "Errei" da disciplina com pior desempenho.
- [ ] **3.8 Simulado:** N questões aleatórias de um filtro, cronômetro, correção ao final.
- [x] **3.9 Reportar erro na questão** (tabela `reportes`; o item sai do ar até a revisão em `/admin/revisao`).

---

## Fase 4: Flashcards

- [ ] **4.1 Contador de cards vencidos** no menu e na página.
- [ ] **4.2 Gerar flashcard a partir de questão errada** (botão no card de resultado).
- [ ] **4.3 Decks do aluno:** criar, editar e excluir cards próprios.
- [ ] **4.4 Meta diária de novos cards** configurável (hoje fixa em 10 em `src/server/flashcards.ts`).
- [ ] **4.5 Atalhos de teclado:** espaço vira, 1 a 4 avaliam.

---

## Fase 5: Desempenho

- [ ] **5.1 Desempenho por assunto** dentro de cada disciplina (clique na linha da tabela).
- [ ] **5.2 Sequência de dias estudando** (streak) e meta diária de questões.
- [ ] **5.3 Filtro de período personalizado** (de/até).
- [ ] **5.4 Desempenho de flashcards** (retenção, cards maduros, revisões por dia).
- [ ] **5.5 Se o histórico crescer muito:** tabela de agregados diários por aluno (`desempenho_diario`) atualizada a cada resposta, para não varrer `respostas`.

---

## Fase 6: Contas

- [ ] **6.1 Login com Google** (Better Auth `socialProviders`, já comentado em `src/lib/auth.ts`).
- [x] **6.2 Recuperar senha e verificar e-mail** (Better Auth + serviço de e-mail transacional com plano grátis, como o Resend).
  **PENDENTE (combinar com o dono):** criar a senha de app do Gmail e cadastrar `GMAIL_USUARIO` e `GMAIL_SENHA_APP` no `.env.local` e na Vercel. Até lá o site não entrega os e-mails.
  Envio pelo Gmail (sem domínio, até ~500 por dia). Quando houver domínio: verificar no Resend, cadastrar `RESEND_API_KEY` e `EMAIL_REMETENTE` na Vercel e remover as variáveis do Gmail.
- [x] **6.3 Página de perfil:** nome, senha, excluir conta.
- [x] **6.4 LGPD:** exportar meus dados e excluir conta com remoção do histórico (as FKs já têm `onDelete: cascade`).
- [x] **6.5 Área do dono** em `/admin`, liberada pelos e-mails de `ADMIN_EMAILS`: gera o prompt de IA por matéria (com as áreas do catálogo) e importa o arquivo com conferência antes de gravar.

---

## Fase 7: Produção e qualidade

- [ ] **7.1 Migrações versionadas:** trocar `db:push` por `db:generate` + `db:migrate` em produção.
- [ ] **7.2 Testes:** Vitest para `src/server` e `scripts/lib`; Playwright para login, responder, flashcard e desempenho.
- [ ] **7.3 CI no GitHub Actions:** typecheck, build e testes em cada PR.
- [ ] **7.4 Rate limit nas server actions** (Better Auth tem rate limit para auth; para `responderQuestao` usar contador simples por usuário).
- [ ] **7.5 Cache do conteúdo:** listas de disciplinas e assuntos mudam só na importação; cachear e invalidar ao importar.
- [ ] **7.6 Monitoramento:** acompanhar linhas lidas no painel do Turso toda semana; logs de erro (Vercel tem logs no grátis).
- [x] **7.7 Visões clara e escura:** paleta inspirada no TEC, botão de tema (cookie) e preferência do aparelho.
- [x] **7.8 PWA:** manifesto (`src/app/manifest.ts`), ícones (`scripts/gerar-icones.ts`), service worker só com a tela "sem internet" (`public/sw.js`, não guarda dados do aluno). Falta testar o layout em 360 px.

---

## Fase 8: Monetização (se for cobrar)

- [ ] **8.1 Hospedagem comercial:** Vercel Pro ou migrar para Cloudflare (Workers + OpenNext), que permite uso comercial no grátis.
- [x] **8.2 Planos:** grátis com 5 questões diferentes por dia (refazer e revisar não gastam) e assinatura mensal de R$ 24,90 (`src/lib/planos.ts`). Flashcards, desempenho e Vade Mecum só para assinantes (cadeado com prévia).
- [x] **8.3 Pagamento:** assinatura recorrente no cartão pelo Mercado Pago (preapproval), webhook, cancelamento pelo aluno e painel de faturamento em `/admin/faturamento`. Falta: credenciais da aplicação "Nóbrega Questões" e webhook configurados na produção.
- [x] **8.4 Página de vendas** na raiz do domínio (visitante vê a vitrine; logado vai para `/estudar`). Termos e privacidade em `/termos` e `/privacidade`; dados do responsável e WhatsApp em `src/lib/legal.ts`.
- [x] **8.5 Efí:** Pix de 30 dias e cartão recorrente pela Efí para pagamentos novos; Mercado Pago só para as assinaturas antigas (`docs/EFI.md`). Falta: configurar a conta e testar (ver `docs/ESTADO-ATUAL.md`).

---

## Fase 9: Entregue depois do plano original (20 a 30/10/2026)

- [x] **9.1 Filtros:** etiquetas com X (um filtro por linha), Opções (dificuldade, tipo, resolução, cada grupo com "Todas"), pastas por crime no Direito Penal, total real do filtro ("Questão X de N"), filtro vazio explica o motivo.
- [x] **9.2 Questões:** tesourinha para riscar alternativas; questão errada volta 4 questões depois (até 3 vezes); bloqueio de questão repetida (`chave_enunciado`); comentário em partes como no TEC (`src/lib/comentario.ts`).
- [x] **9.3 Ranking:** Fuzil de Questões e Bom de Mira (número de acertos de primeira, mínimo de 55% de acerto; empate pela porcentagem), tema militar com patentes e pódio, sequência de acertos; resposta a menos de 8 s da anterior é chute e não pontua (tabela `placar`).
- [x] **9.3.1 Ranking do mês:** zera todo dia 1º (`placar_mes`); no fechamento o resultado fica em `ranking_mensal` e cada aluno recebe a posição e um feedback motivacional por e-mail e em /ranking (aviso em /estudar nos primeiros 7 dias).
- [x] **9.4 Vade Mecum** (só assinantes): 41 leis do Planalto em leitura guiada (selos de atualização, palavras da banca, aviso do STF), "N questões cobram este artigo" e "Entender este artigo" (explicações aprovadas pelo professor em `/admin/vade-mecum`).
- [ ] **9.5 Professor revisar as 126 explicações** do lote 1 em `/admin/vade-mecum` (35 marcadas para conferir vêm primeiro).
- [ ] **9.6 Grifos e anotações do aluno na lei** (tabela nova na produção).
- [ ] **9.7 Explicação do CP art. 313-A** (descartada do lote 1 por ter sido escrita sobre o texto errado) e lote 2 de explicações.
- [ ] **9.8 Certo ou errado:** faltam cerca de 11.500 para a meta de 50 por área (`docs/FALTA-CERTO-ERRADO.md`). Decidir se o `/gerar-lote` passa a gerar certo ou errado.

---

## Decisões registradas

| Decisão | Motivo |
|---|---|
| Turso em vez de Neon/Supabase | 1 milhão de questões ocupa 2 a 4 GB; Turso grátis tem 5 GB, Neon e Supabase não comportam no grátis |
| Alternativas em JSON na questão | 1 escrita por questão na importação (cota de 10 milhões de escritas/mês) |
| Tabela `contagens` | `COUNT(*)` em 1 milhão a cada página estouraria a cota de leituras |
| `respostas` + `status_questao` | histórico completo para o desempenho e estado atual barato para os filtros |
| "Acertou/errou" pela última tentativa | padrão das plataformas de questões; o histórico completo continua em `respostas` |
| Janela de 7 dias inclui hoje | "últimos 7 dias" = hoje e os 6 anteriores |
| Explicações do Vade Mecum só depois de aprovadas | texto jurídico escrito por IA pode errar; o professor revisa antes do aluno ver |
| Chute (menos de 8 s) não pontua no ranking | evita subir no ranking clicando sem ler |
| UTC-3 fixo | Brasil sem horário de verão desde 2019; trocar por fuso por usuário se atender outros países |
