# Atlas — Etapa 4 (Evolução Física, Relatórios Gerais, Treino, Nutrição & Hidratação)

Continuação modular offline-first do aplicativo **Atlas**, com interface inspirada no iOS e superfícies translúcidas mais leves, temas, widgets personalizáveis e todos os módulos das Etapas 1, 2 e 3, agora expandido com **Evolução Física** e **Relatórios Gerais**.

## Novidades da Etapa 4
- `js/db/indexeddb.js`: Migração não-destrutiva para `AtlasDB` v3 com stores `body_weights`, `body_measurement_types`, `body_measurements` e `progress_photos` (armazenamento local otimizado com `Blob` comprimido + miniatura).
- `js/modules/body.js`:
  - **Peso Corporal:** Registro com valor (kg), data, horário e observações; histórico cronológico com edição/exclusão; variação vs. registro anterior e início do período; filtro de período e comparação entre períodos equivalente sem dados inventados.
  - **Medidas Corporais:** Medidas padrão pré-cadastradas (Braços, Antebraços, Peito, Cintura, Abdômen, Quadril, Coxas, Panturrilhas) + criação de medidas personalizadas; histórico, edição, exclusão, gráfico temporal e comparação entre duas datas.
  - **Fotos de Evolução:** Importação local com redimensionamento otimizado (miniatura leve para galeria + versão otimizada sob demanda), visualização individual, exclusão isolada e comparação lado a lado entre datas diferentes.
- `js/modules/analytics.js`: **Relatórios Gerais** consolidados por período (`7d`, `30d`, `90d`, `6m`, `1 ano` ou `Personalizado`) reunindo evolução do peso, evolução das medidas, progressão de cargas nos exercícios, frequência de treinamento, volume de treinamento, consistência alimentar e cumprimento das metas de hidratação.
- `js/ui/dashboard.js`: Painel inicial integrado com cartões configuráveis exibindo peso atual, variação recente, últimas medidas registradas, frequência semanal de treinos, progressão de cargas, consistência alimentar e cumprimento da meta de hidratação.

## v6 — auditoria + polimento (2026-12-18)
Ver `ANALISE-E-MELHORIAS.md`. Resumo: sessão persistente com restauração, PWA instalável
(manifest + ícones + atalhos), service worker stale-while-revalidate, voltar do Android,
descanso por timestamp com vibração, Desfazer em exclusões, backup sem credenciais com
share sheet, relatório de água com denominador por calendário, peso com 2 casas, card de
meta corporal (média de 7 pesagens) e camada `css/polish.css` de UI/UX/animações.

## v7 — kcal/proteína + templates (2026-12-18)
- Biblioteca pessoal de 20 alimentos com kcal/proteína aproximados e editáveis
  (hipercalórico pelo rótulo real: 2 scoops = 270 kcal/8 g). Adicionar pela
  biblioteca nos modais de consumo e planejamento; mudar a quantidade recalcula;
  alimento novo com kcal entra na biblioteca ao salvar.
- Totais do dia (consumido × meta, faltam X), badge kcal/proteína por refeição,
  multiplicador de porção (½/1/1½/2), metas editáveis em Configurações
  (padrão 2.700 kcal / 135 g), kcal/proteína no painel inicial e média
  kcal/proteína por dia registrado nos Relatórios.
- Modelo de refeições da rotina (café leve 08:00, almoço 12:00, pós-treino
  16:30 nos dias de treino, jantar 19:00, ceia 22:30; dia de treino ≈
  2.601 kcal / 141 g) e modelo de treino 5 dias no split seg–sáb com
  descanso qui/dom. Aplicar não sobrescreve nada e não duplica.
- Painel inicial mostra "Treino de hoje" (ou descanso) a partir dos dias
  da semana das fichas do modelo.
