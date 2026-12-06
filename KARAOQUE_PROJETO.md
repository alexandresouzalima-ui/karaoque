# 🎤 KaraOque? — Guia de Projeto & Manutenção

Arquivo salvo para abrir, recarregar e dar manutenção rapidamente no projeto **KaraOque?** no futuro.

## 📍 Onde está o projeto
- **Pasta local:** `/Users/macbookairm1/.gemini/antigravity/scratch/karaoque`
- **Arquivo de Workspace (abrir no Antigravity / VS Code):** `karaoque.code-workspace`
- **Repositório GitHub (`main`):** https://github.com/alexandresouzalima-ui/karaoque
- **Site em Produção (Vercel — Frontend + API `/api/playback-search`):** https://karaoque-xi.vercel.app
- **Preview Estático (GitHub Pages):** https://alexandresouzalima-ui.github.io/karaoque/
- **Projeto Vercel:** `reboot-app/karaoque` (conectado ao GitHub; qualquer `git push` na branch `main` publica automaticamente)

---

## 🚀 Comandos Rápidos para Manutenção

```bash
# Entrar na pasta do projeto
cd /Users/macbookairm1/.gemini/antigravity/scratch/karaoque

# Instalar dependências (se abrir em outro computador)
npm install

# Rodar localmente (PC + celular na mesma rede)
npm run dev

# Validar TypeScript e build de produção
npm run build

# Rodar servidor Node de produção localmente (porta 3000)
npm start

# Publicar alterações (GitHub + Deploy automático na Vercel)
git add -A
git commit -m "descreva a alteração"
git push origin main

# Ou forçar deploy direto pelo Vercel CLI
npx vercel deploy --prod --yes
```

---

## 🧩 Mapa da Arquitetura do Código

### Frontend & Palco
- `src/App.tsx` — Controle de telas (`gallery`, `stage`, `results`, `settings`, `sing_empty`), persistência local, pré-carregamento da API do YouTube e detecção automática de permissão do microfone.
- `src/components/Header.tsx` — Cabeçalho fixo com `safe-area-inset-top` e logo oficial `public/icons/logo-96.png`.
- `src/components/MobileBottomNav.tsx` — Navegação inferior mobile em 3 abas: **Lista** (esquerda) | **Microfone central elevado (Cantar)** | **Áudio & Config** (direita).
- `src/components/SongGallery.tsx` — Galeria com abas (*Prontas*, *Banco Online 1.000 músicas*, *Favoritos*, *Importadas*), filtros por estilo musical, ordem A–Z / Artista e paginação **Carregar mais (+200 músicas)**.
- `src/components/SongSetupModal.tsx` — Configuração antes de cantar (transposição `-6` a `+6` com botão **Ouvir tom**, escolha de versão de playback de estúdio, ajuste do segundo da 1ª voz, teste rápido de microfone e remoção de voz para MP3).
- `src/components/KaraokeStage.tsx` — Palco principal com letra centralizada grande (varredura palavra por palavra), **5 jurados compactos abaixo da letra**, barra de sincronia ao vivo (`-2s`, `-0.5s`, `1º Verso agora`, `Escolher verso`, `+0.5s`, `+2s`), mini player de estúdio embutido no rodapé (sem sobrepor a letra) e warm-start automático do YouTube.
- `src/components/TheVoiceStage.tsx` — 5 jurados com cadeiras giratórias 3D que viram e dançam continuamente nos marcos **10, 20, 50, 70 e 90 pontos**.
- `src/components/AudioSettingsView.tsx` — Tela de **Áudio & Config** com aprovação padrão do microfone, dispositivo padrão, tom/volume padrão, guia vocal, remoção de voz e contagem regressiva (`0s / 3s / 5s`).
- `src/components/MicTestModal.tsx` — Teste completo do microfone (osciloscópio ao vivo, medidor VU, afinador YIN, gravação de 4s com reprodução e retorno no fone).
- `src/components/ResultsScreen.tsx` & `src/components/RankingModal.tsx` — Tela final de nota `0–100`, memes por faixa de pontuação (`src/data/scoreMemes.ts`) e ranking opcional por cantor.
- `src/components/ImportSongModal.tsx` — Importador de MP3/WAV com busca automática de letras sincronizadas `.lrc` no LRCLIB.

### Áudio, Afinação & Banco de Músicas
- `src/audio/pitchDetector.ts` — Algoritmo **YIN** de detecção de pitch em tempo real + gerenciador de **stream de microfone aquecido** (`preApproveMicrophone`, `checkMicrophonePermission`, `setKeepWarmMicStream`) para não pedir permissão a cada música.
- `src/audio/youtubePlayer.ts` — Player oficial YouTube IFrame API (`autoplay`, `playsinline`, pré-carregamento e warm-start durante a contagem).
- `src/audio/songPlayer.ts` — Motor Web Audio para faixas Demo, MP3 importados (com redução vocal Mid-Side) e streams completos.
- `src/audio/scoringEngine.ts` — Motor de pontuação `0–100` (tolerâncias sociais + avaliação por escala musical nos playbacks online).
- `src/services/musicDatabase.ts` — Busca exclusivamente **músicas completas** (zero previews de 30s), valida autenticidade da letra no LRCLIB (incluindo números em português como `500` ↔ `quinhentos`) e casa duração com o playback oficial.
- `src/data/catalog/` — Catálogo modular de **1.000 músicas únicas**:
  - `gospel.ts` (Gospel anos 80 até hoje)
  - `sertanejo.ts`
  - `pagodeSamba.ts`
  - `rock.ts`
  - `classicos90e2000.ts`
  - `mpbForroPop.ts`

### Backend / Serverless & PWA
- `server/playbackSearch.mjs` — Busca dupla paralela e ranqueamento rigoroso de playbacks oficiais de estúdio via `yt-search` (prioriza canal oficial/Topic/gravadoras sem vinhetas, rejeita medleys/pot-pourris/tutoriais/MIDI/slowed e penaliza ao vivo, troca de tom e covers solo).
- `server/syncReport.mjs` & `api/sync-report.js` — Endpoint Serverless (`POST /api/sync-report`) que recebe alertas de usuários sobre músicas fora de sincronia ou com letra fora de ordem e cria/agrupa automaticamente GitHub Issues com a label `sync-report` em `alexandresouzalima-ui/karaoque` (requer env `GITHUB_TOKEN` configurada na Vercel).
- `src/data/songSyncOverrides.ts` & `src/data/songSyncOverrides.json` — Registro de ajustes definitivos verificados por música (`youtubeVideoId`, `preferredLrcId`, `customSyncedLyrics`, `lyricDelaySec`, `verified`), aplicado automaticamente no carregamento das músicas.
- `scripts/autoFixSyncReport.mjs` & `.github/workflows/auto-sync-triage.yml` — GitHub Action automática disparada sempre que uma Issue `sync-report` é aberta/comentada: analisa os relatos, busca um par playback × letra melhor (ou calibra o atraso sugerido), valida o build, faz **auto-merge na `main`** em casos de alta confiança (`Δ ≤ 3s`, zero versos fora de ordem, paridade estúdio/ao vivo, ou consenso de ≥2 relatos de atraso) e abre PR para revisão nos demais casos.
- `api/playback-search.js` & `api/itunes.js` — Funções Serverless da Vercel (`vercel.json`).
- `server.mjs` — Servidor Node standalone para rodar o build completo em qualquer host Node.
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` — Identidade visual PWA (logo personalizada `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `logo-96.png`).

---

## 📌 Regras de Produto Definidas pelo Criador (Preservar em Manutenções)
1. **Zero trechos de 30 segundos:** exibir apenas músicas completas.
2. **Playbacks de estúdio reais:** nunca voltar para sintetizador/metrônomo nas músicas online.
3. **Palco The Voice:** letra grande centralizada + 5 jurados compactos abaixo virando e dançando em `10, 20, 50, 70 e 90` pontos.
4. **Sem sobreposição visual:** contagem regressiva limpa sem texto atrás; mini player de áudio embutido no rodapé sem cobrir a letra; apenas a letra validada (sem segunda opção duplicada no setup).
5. **WebApp Mobile (PWA):** menu inferior com `Lista` | `Microfone central (Cantar)` | `Áudio & Config`, sem vazamento lateral, logo visível no topo e ícone personalizado do KaraOque?.
6. **Microfone padrão e play fluido:** aprovação do microfone salva como padrão nas configurações e início automático da música sem telas extras de bloqueio.
