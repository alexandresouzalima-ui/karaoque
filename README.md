# 🎤 KaraOque?

**KaraOque?** é um karaokê online responsivo (PC e celular) construído com **React + Vite + TypeScript** e **Web Audio API**. Ele capta o áudio do microfone em tempo real, exibe barras de notas no estilo **SingStar / UltraStar** e atribui uma **nota de 0 a 100** conforme a precisão da sua afinação.

## ✨ Recursos

- **Galeria Híbrida**:
  - **7 músicas demo prontas** (sintetizadas via Web Audio com acompanhamento harmônico, baixo, pulso rítmico e guia vocal opcional).
  - **Importação de músicas próprias**: envie arquivos `MP3`, `WAV`, `OGG` ou `M4A` junto com letras sincronizadas `.lrc` (ou texto simples). O app analisa o áudio localmente para gerar barras de pitch automaticamente.
- **Escolha de Tom e Letras antes de cantar**:
  - Seletor de **transposição de tom (-6 a +6 semitons)** com atalhos (`Grave -3`, `Original 0`, `Agudo +3`) e botão **Ouvir tom**.
  - Prévia completa da letra e **teste rápido de microfone** antes de iniciar.
- **Palco Estilo SingStar / UltraStar**:
  - Detecção de pitch em tempo real usando algoritmo **YIN** (baixa latência e resistente a erros de oitava, compatível com vozes graves e agudas).
  - Barras de notas rolantes em 60fps, trilha luminosa da sua voz, partículas ao cravar a nota, dica instantânea (`↑ Suba um pouco`, `↓ Desça um pouco`, `Afinado! ✓`) e nota `0–100` ao vivo.
- **Resultado Final Detalhado**:
  - Nota animada de `0` a `100`, classificação (`S+` a `D`), distribuição de afinação, maior sequência (combo), gráfico de desempenho por trecho e salvamento automático das melhores notas no navegador.

## 🚀 Como executar localmente

```bash
npm install
npm run dev
```

Para testar no **celular** na mesma rede Wi-Fi, acesse o endereço de rede exibido pelo Vite (lembre-se que navegadores móveis costumam exigir `HTTPS` ou `localhost` para liberar acesso ao microfone).
