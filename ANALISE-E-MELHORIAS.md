# Atlas — análise completa e melhorias (v6)

App pessoal, só no seu celular. Auditoria de todos os módulos + correções aplicadas nesta versão.
Original preservado intacto; esta pasta é a versão trabalhada.

## Veredito em uma frase
O Atlas já era um bom **rastreador de adesão** (treinou? comeu conforme o plano? bebeu água? pesou?),
com visual iOS coeso acima da média de app pessoal. Os problemas eram de **confiabilidade no celular**
(sessão que sumia, PWA não instalável, números que inflavam) — foi nisso que mexi primeiro.
O maior buraco de função continua sendo **kcal/proteína**: ele responde "cumpri o plano?",
mas ainda não "comi o suficiente para sair dos 58 e chegar aos 70 kg?".

## O que cada parte faz (de verdade)

| Área | Existe | Observação |
|---|---|---|
| Início (dashboard) | 7 widgets ligáveis: evolução física, treino/progressão, nutrição de hoje, hidratação (+250/+500 ml em 1 toque), início rápido de fichas, volume 7d, PRs | Ordem fixa, sem reordenar |
| Treinos | Criar/editar/excluir fichas, séries, faixa de reps, descanso por exercício | Nenhuma ficha vem pronta |
| Sessão | Carga anterior pré-preenchida, cronômetro, descanso automático, +série/+exercício, volume ao vivo | Era o ponto mais frágil (ver correções) |
| Exercícios | 34 padrão em PT-BR, busca, filtro por grupo, personalizados | Sem instrução/mídia (ok p/ uso pessoal) |
| Histórico | Lista com data/duração/volume/top set, excluir | Sem calendário, busca ou "repetir treino" |
| Nutrição | Plano semanal, status em 1 toque (conforme/substituída/parcial/não feita), copiar dia/refeição, histórico + calendário, consistência ponderada | **Sem kcal, proteína ou macros** |
| Água | Anel, quick-add 150/250/500, meta editável, relatórios semana/mês | Sólido |
| Corpo | Peso, 8 medidas + personalizadas, fotos com compressão e comparador A/B | Tudo local |
| Relatórios | 7 seções por período (peso, medidas, cargas, frequência, volume, comida, água, PRs) | Gráficos SVG próprios |
| Configurações | Tema claro/escuro/sistema, 5 cores, widgets, backup JSON com checksum, lembretes | Lembretes reais só no app Android (Capacitor) |
| Acesso | Conta local e-mail/senha ou visitante, onboarding de metas | É trava de tela, não criptografia dos dados |

## Problemas encontrados (os que importavam)

### Podiam te fazer perder treino/dados
1. **Sessão ativa só em memória** — fechar o app ou o Android matar a aba no meio do treino apagava tudo.
2. **Iniciar outra ficha sobrescrevia** a sessão ativa sem aviso; descartar/excluir sem confirmação nem desfazer.
3. **Seed destrutivo** — se a flag interna sumisse (settings limpas, restauração parcial), o app apagava todos os seus dados ao abrir.
4. **Sem `storage.persist()`** — o Chrome podia despejar o banco (incl. fotos) sob pressão de espaço.
5. **Backup exportava senha (hash) e sessão** em texto puro; checksum detecta corrupção, não protege confidencialidade.

### Números que enganavam
6. **Relatório de água** dividia só pelos dias registrados: 1 dia bom em 30 = "100%". Contradizia a aba Água.
7. **Consistência alimentar** idem: dia sem abrir o app some do denominador (ainda não corrigido por completo — ver "ainda falta").
8. **Peso com 1 casa decimal**: 58,35 kg virava "58,4" e variação pequena virava "0,0".
9. Faixa de reps da ficha **não aparecia na sessão**; "PRs ativos" conta qualquer exercício já feito, até com 0 kg.

### Celular / plataforma
10. **PWA não instalável**: manifest não linkado, `icons: []` — no Android virava só atalho com barra de URL.
11. **Service worker** precacheava `app.js` sem a query que o HTML usa → offline podia servir HTML como script; cache-first puro prendia você numa versão velha.
12. **Botão voltar do Android** fechava o app em vez de voltar de tela/modal.
13. **Descanso contava por `setInterval` decrementando**: tela apagada = timer atrasado; sem vibração.
14. Zoom bloqueado, alvos de toque de 30–40px (pequenos pra academia), label da nav ~9px, contraste fraco do texto muted e dos accents âmbar/verde, sem foco visível, flash branco ao abrir no tema escuro, banner de descanso sobreposto ao card do treino, blur pesado em todo card (custo de FPS/bateria no Android), toast no topo sem "Desfazer", modal sem Esc/toque-fora/foco.
15. **Notificações simuladas no navegador** com botão de teste dizendo "agendado" — promessa que o PWA não cumpre.
16. "Continuar sem conta" **apagava a conta existente** (lockout do próprio dono).

## O que eu já corrigi nesta v6

**Confiabilidade**
- Sessão salva rascunho a cada alteração e **restaura ao reabrir** ("Treino em andamento restaurado → Continuar"), com validade de 12h.
- Confirmar antes de sobrescrever treino ativo e de descartar; **Desfazer** ao excluir ficha, exercício e sessão do histórico.
- Seed nunca mais apaga dados por flag ausente.
- `storage.persist()` pedido na abertura.
- Backup sem senha/sessão, com **share sheet** (Drive/WhatsApp), data do último backup em Configurações e login atual preservado ao restaurar.
- "Sem conta" não sobrescreve conta existente; sair pede confirmação.

**Números honestos**
- Água no relatório agora divide pelos **dias decorridos** do período (igual à aba Água).
- Peso corporal exibido com **2 casas** (58,35 kg).
- Meta de reps da ficha aparece na sessão ("Meta 8-12 reps").
- Novo card **Meta: 70 kg** no Início: média das últimas 7 pesagens, barra de progresso desde o primeiro registro e quanto falta. Meta editável em Configurações → Dados e segurança.

**App de verdade no Android**
- Manifest linkado + ícones 192/512/maskable gerados + atalhos (Registrar água / Treinos / Registrar peso, via `#hydration` etc.).
- Service worker novo: stale-while-revalidate, precache item a item, nunca serve HTML no lugar de JS.
- **Voltar do Android** volta de tela; Esc/toque fora fecham modal; troca de rota reseta scroll, atualiza título e `aria-current`; toque rápido não renderiza fora de ordem; tocar na aba ativa rola ao topo.
- Descanso por **timestamp** (tela apagada não atrasa) + **vibração** ao acabar, ao marcar série e ao salvar treino; não dispara descanso após a última série; desmarcar cancela.
- Teste de notificação honesto no navegador.

**UI/UX e animações** (`css/polish.css`, camada nova por cima — identidade preservada)
- Alvos de toque ≥44–48px (botão de série 48px), label da nav legível, inputs 16px (sem zoom automático) e teclado numérico (`inputmode`) nos campos de número.
- Contraste do texto secundário/muted e dos accents claros corrigido; foco visível; zoom liberado.
- Entrada de tela com stagger suave, cápsula da nav com spring, modal como bottom sheet animado com trava de fundo, toast embaixo acima da nav com ação, pop ao concluir série, barra de meta animada, números tabulares (não "pulam").
- Vidro (blur) só onde flutua (nav, topo, modal, toast); cards sólidos = mais FPS e menos bateria.
- Sem flash de tema ao abrir; tema "sistema" acompanha troca do Android com app aberto.
- `prefers-reduced-motion` respeitado.

## Comparação com os apps de referência

- **Strong/Hevy/Jefit**: ganham em sessão à prova de fechar o app, descanso com vibração, tipos de série (aquecimento/falha/drop), supersets, calendário de consistência e biblioteca gigante. A v6 iguala o essencial de confiabilidade; biblioteca gigante e social não valem pra você.
- **MyFitnessPal/Yazio**: base de alimentos e código de barras, mas lentos pra prato caseiro repetido e com paywall. Seu plano semanal com check em 1 toque é **melhor pra sua rotina** que diário livre.
- **MacroFactor / Happy Scale**: referência no que falta — gasto adaptativo pela tendência do peso, peso suavizado, marcos e projeção. O card de meta com média de 7 pesagens é o primeiro passo nessa direção.
- **Waterllama**: lembretes inteligentes e tipos de bebida; sua água já é sólida, falta contar leite/shake como líquido.
- **Onde o Atlas ganha de todos**: treino + comida + água + peso/medidas/fotos num painel só, PT-BR, offline, sem conta, anúncio ou paywall. Não copie o catálogo deles; amarre treino, comida e a meta de 70 kg na mesma tela — é o que nenhum deles faz por você.

## Ainda falta (priorizado pra você)

**P0 — próxima rodada**
1. **Kcal + proteína com biblioteca pessoal mínima** (~15 itens seus: arroz, feijão, frango/carne/ovo, leite, pão/torrada, hipercalórico por scoop, pasta de amendoim, banana, azeite) + meta diária e "faltam X kcal / Y g" no dia. Sem base gigante.
2. **Template inicial em 1 toque** (café leve, almoço arroz+feijão+proteína, hipercalórico à tarde, jantar, ceia) + fichas de exemplo editáveis no seu split de 5 dias, em vez de começar do zero.
3. **Denominador da consistência alimentar**: dia sem registro contar como não cumprido (ou "sem registro" explícito), pra o relatório não mentir justamente nos dias ruins.
4. **"Treino de hoje"** no Início: fichas ligadas aos dias da semana, próxima da sequência e meta semanal (ex.: 3/5).

**P1**
5. Sugestão de progressão na sessão ("bateu o topo da faixa em todas → +2,5 kg"), repetir ontem/favoritos na nutrição, campo de apetite (1–5) por refeição, multiplicador de porção (½/1/1½/2 pratos).
6. Lembretes ligados ao plano (horário de cada refeição, ceia, pesagem) — exige decidir: **Capacitor** (app Android de verdade, notificação local) ou PWA assumido sem lembrete. Hoje é meio-termo, o pior dos dois.
7. Histórico com calendário/busca/"repetir treino", detalhe do exercício com PR e gráfico, tipos de série e notas.

**P2**
8. Veredito semanal cruzando peso × comida × treino ("média +0,2 kg · consistência 82% → manter / +200 kcal"), streaks, exportar CSV, foto mensal guiada com slider, calculadora de anilhas, wake lock durante o treino.

## Como usar no celular
Sirva a pasta por HTTPS (ou abra via servidor local na mesma rede para testar) e use
**Chrome → ⋮ → Instalar app / Adicionar à tela inicial**. Sem HTTPS o Chrome não instala PWA
nem registra service worker. Seus dados atuais não migram sozinhos entre origens diferentes:
exporte o backup na versão antiga e restaure na nova (Configurações → Dados e segurança).

## Testes feitos
Sintaxe de todos os JS (`node --check`), manifest válido, servidor local respondendo 200 em
HTML/manifest/SW/CSS/JS/ícones. Não foi testado num aparelho real — vale abrir no seu celular
e conferir instalação, restauração de treino e vibração do descanso.
