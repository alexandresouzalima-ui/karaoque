# 🎤 KaraOque?

**KaraOque?** é um WebApp (PWA) de karaokê online responsivo para **PC e celular**, construído com **React 18 + Vite 6 + TypeScript + Web Audio API + Vercel Serverless Functions**.

🌐 **Acesse online:** https://karaoque-xi.vercel.app

## ✨ Principais Recursos
- **Biblioteca com 1.000 músicas completas** (Gospel anos 80 até hoje, Sertanejo, Pagode & Samba, Rock, Clássicos 90/2000, MPB, Forró & Pop) com filtro por estilo musical, ordem alfabética (A–Z) ou por artista e botão **Carregar mais (+200)**.
- **Playbacks de Estúdio Reais:** busca automatizada via `/api/playback-search` priorizando versões oficiais de estúdio + letras sincronizadas e verificadas no **LRCLIB** (sem trechos de 30s).
- **Palco The Voice (5 Jurados):** letra grande centralizada com varredura palavra por palavra e 5 jurados abaixo que viram a cadeira e dançam ao atingir **10, 20, 50, 70 e 90 pontos**.
- **Nota 0–100 em Tempo Real:** detector de pitch **YIN**, aprovação automática padrão do microfone com teste completo (osciloscópio + gravação de 4s), ranking de cantores e memes por faixa de nota.
- **WebApp Mobile (PWA):** logo personalizada instalável na tela inicial de iPhone e Android + barra inferior de 3 menus (`Lista` | `Microfone central` | `Áudio & Config`).
- **Importação Local:** importe seus próprios `MP3/WAV` com modo de remoção de voz em tempo real e busca automática de `.lrc`.

## 🚀 Como executar e manter

Consulte o guia completo em [`KARAOQUE_PROJETO.md`](./KARAOQUE_PROJETO.md) ou abra o arquivo [`karaoque.code-workspace`](./karaoque.code-workspace).

```bash
npm install
npm run dev      # Desenvolvimento local
npm run build    # Validação TypeScript + build de produção
npm start        # Servidor Node de produção (dist + /api/*)
```
