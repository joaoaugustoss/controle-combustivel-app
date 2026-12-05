# Controle Combustível — GM3 PWA (GitHub Pages + Google Sheets)

Aplicativo Web Progressivo (**PWA** com **Google Material 3**) instalável direto no Android Chrome sem APK e sem bloqueio de perfil de trabalho, usando sua planilha **Controle Combustível** do Google Sheets como banco de dados via Google Apps Script.

## Recursos

- **PWA Instalável & Offline-First**: Manifesto completo (`manifest.json`), ícones GM3 e Service Worker (`sw.js`) — funciona offline no posto e sincroniza automaticamente ao voltar o sinal.
- **Painel & Filtros**: Período (`Tudo`, `Mês atual`, `Último mês`, `3M`, `6M`, `12M`), ano, mês e volume (`< 20 L` / `≥ 20 L`), KPIs e 4 gráficos interativos (Gasto Mensal, Consumo `km/L`, Preço/L e Custo/km).
- **Novo Abastecimento**: Grava na primeira linha vazia da `Página1` preservando todas as fórmulas (`Distância`, `Preço por Litro`, `Mês/Ano`, `Mês`, `Ano`).
- **Manutenção (`Página2`) & Calculadoras**: Registro de serviços com quilometragem, data, próxima revisão, **valor (R$)** e observações, além da regra dos 70% Etanol vs. Gasolina, estimador de viagem, previsão do próximo abastecimento e orçamento mensal.
- **Privacidade**: Nenhum dado pessoal fica no repositório público; a URL `/exec` e o `API_SECRET` ficam salvos apenas no `localStorage` do seu celular.

## Como Publicar & Instalar no Celular

1. **GitHub Pages**: Em **Settings → Pages → Build and deployment**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / pasta **`/ (root)`** → **Save**.
2. **Atualize o Google Apps Script na planilha**:
   - Abra sua planilha → **Extensões → Apps Script** → cole [`apps-script/Code.gs`](apps-script/Code.gs).
   - Defina um `API_SECRET` forte no topo do arquivo.
   - Clique em **Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão** com **Executar como: Eu** e **Quem pode acessar: Qualquer pessoa** *(protegido pelo seu `API_SECRET`)* → **Implantar**.
3. **Instale no Android / iOS**:
   - Abra a URL do GitHub Pages (`https://joaoaugustoss.github.io/controle-combustivel-app/`) no navegador do celular.
   - No Android (Chrome): toque em **⬇ Instalar** (ou **⋮ → Instalar aplicativo**). No iOS (Safari): toque em **Compartilhar → Adicionar à Tela de Início**.
   - Abra **Configurações (⚙)** no app, cole a URL `/exec` e o `API_SECRET`, toque em **Testar Conexão** e **Salvar**!
