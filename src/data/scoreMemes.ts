export interface ScoreMeme {
  id: string;
  topText: string;
  bottomText: string;
  emoji: string;
  reaction: string;
  tag: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
}

const MEMES_LEGENDARY: ScoreMeme[] = [
  {
    id: 'legend-1',
    topText: 'OS 4 JURADOS VIRARAM A CADEIRA',
    bottomText: 'ANTES MESMO DO REFRÃO!',
    emoji: '🏆🔥',
    reaction: 'Já pode assinar contrato com a gravadora, porque isso foi nível estúdio!',
    tag: 'MODO LENDA',
    bgFrom: '#0ea5e9',
    bgTo: '#6366f1',
    accent: '#22d3ee',
  },
  {
    id: 'legend-2',
    topText: 'QUANDO VOCÊ SOLTA A VOZ',
    bottomText: 'E ATÉ O AUTOTUNE PEDE AUTÓGRAFO',
    emoji: '👑🎤',
    reaction: 'Afinação cirúrgica! O palco do Rock in Rio já tá reservado.',
    tag: 'AFINAÇÃO ABSURDA',
    bgFrom: '#ec4899',
    bgTo: '#8b5cf6',
    accent: '#f9a8d4',
  },
];

const MEMES_GREAT: ScoreMeme[] = [
  {
    id: 'great-1',
    topText: 'OS VIZINHOS ABRIRAM A JANELA',
    bottomText: 'SÓ PRA APLAUDIR E PEDIR BIS!',
    emoji: '🌟👏',
    reaction: 'Showzaço! Passa o microfone não, que hoje o karaokê é todo seu.',
    tag: 'ESTRELA DA NOITE',
    bgFrom: '#10b981',
    bgTo: '#06b6d4',
    accent: '#6ee7b7',
  },
  {
    id: 'great-2',
    topText: 'CHURRASCO LIBERADO',
    bottomText: 'ACHEI QUEM VAI CANTAR EVIDÊNCIAS!',
    emoji: '🎸✨',
    reaction: 'Mandou muito bem! Afinação firme e energia lá em cima.',
    tag: 'APROVADÍSSIMO',
    bgFrom: '#8b5cf6',
    bgTo: '#0ea5e9',
    accent: '#c4b5fd',
  },
];

const MEMES_GOOD: ScoreMeme[] = [
  {
    id: 'good-1',
    topText: 'NÃO GANHA O GRAMMY AINDA',
    bottomText: 'MAS JÁ PODE CANTAR NO CHUVEIRO DE PORTA ABERTA!',
    emoji: '🚿🎶',
    reaction: 'Muito bom! Mais uma rodada aquecendo a garganta e vem o 95+.',
    tag: 'MANDOU BEM',
    bgFrom: '#6366f1',
    bgTo: '#a855f7',
    accent: '#ddd6fe',
  },
  {
    id: 'good-2',
    topText: 'QUASE ENGANOU O PRODUTOR',
    bottomText: 'SÓ FALTAVA UM GOLE D’ÁGUA PRO REFRÃO!',
    emoji: '😎🎵',
    reaction: 'Performance super divertida! Dá pra testar subir ou baixar 1 tom.',
    tag: 'NO CAMINHO DO SHOW',
    bgFrom: '#0284c7',
    bgTo: '#7c3aed',
    accent: '#7dd3fc',
  },
];

const MEMES_FUNNY_MID: ScoreMeme[] = [
  {
    id: 'mid-1',
    topText: 'O IMPORTANTE É A EMOÇÃO',
    bottomText: 'A AFINAÇÃO A GENTE NEGOCIA DEPOIS',
    emoji: '😂❤️',
    reaction: 'Nota 100 em carisma e entrega! Na próxima o tom encaixa perfeitamente.',
    tag: 'CANTOU COM A ALMA',
    bgFrom: '#d97706',
    bgTo: '#db2777',
    accent: '#fde047',
  },
  {
    id: 'mid-2',
    topText: 'REMIX EXCLUSIVO AO VIVO',
    bottomText: 'NEM O COMPOSITOR SABIA DESSAS NOTAS!',
    emoji: '🎛️😅',
    reaction: 'Criatividade pura! Experimente ajustar o tom (-3 ou +3) antes de repetir.',
    tag: 'VERSÃO IMPROVISADA',
    bgFrom: '#ea580c',
    bgTo: '#9333ea',
    accent: '#fdba74',
  },
];

const MEMES_CHAOS: ScoreMeme[] = [
  {
    id: 'chaos-1',
    topText: 'OS CACHORROS DO BAIRRO INTEIRO',
    bottomText: 'ENTRARAM NO CORAL COM VOCÊ!',
    emoji: '🐶🎤',
    reaction: 'Coragem 100/100! Ativa o Guia Vocal e bora pra revanche!',
    tag: 'CORAGEM INABALÁVEL',
    bgFrom: '#e11d48',
    bgTo: '#f97316',
    accent: '#fda4af',
  },
  {
    id: 'chaos-2',
    topText: 'ATÉ A PREVISÃO DO TEMPO MUDOU',
    bottomText: 'CHANCE DE CHUVA SUBIU PRA 98%!',
    emoji: '🌧️🤣',
    reaction: 'O karaokê foi feito pra dar risada mesmo — tente de novo que a nota sobe!',
    tag: 'INVOCOU A CHUVA',
    bgFrom: '#be123c',
    bgTo: '#7e22ce',
    accent: '#fda4af',
  },
];

const MEMES_SILENT_LOW: ScoreMeme[] = [
  {
    id: 'low-1',
    topText: 'MODO PLAYBACK MÍMICO ATIVADO?',
    bottomText: 'SOLTA O GOGÓ NO MICROFONE!',
    emoji: '🤐🔍',
    reaction: 'Quase não ouvimos sua voz! Confira o Teste de Microfone e cante sem medo.',
    tag: 'CADÊ A VOZ?',
    bgFrom: '#475569',
    bgTo: '#be123c',
    accent: '#fda4af',
  },
  {
    id: 'low-2',
    topText: 'PELO MENOS NINGUÉM PODE DIZER',
    bottomText: 'QUE VOCÊ NÃO APERTOU PLAY!',
    emoji: '💀🎤',
    reaction: 'Valeu pela participação! Aproxime o microfone e vai sem vergonha na próxima!',
    tag: 'PARTICIPAÇÃO ESPECIAL',
    bgFrom: '#334155',
    bgTo: '#e11d48',
    accent: '#fecdd3',
  },
];

export function getMemesForScore(score: number): ScoreMeme[] {
  if (score >= 93) return MEMES_LEGENDARY;
  if (score >= 82) return MEMES_GREAT;
  if (score >= 68) return MEMES_GOOD;
  if (score >= 48) return MEMES_FUNNY_MID;
  if (score >= 22) return MEMES_CHAOS;
  return MEMES_SILENT_LOW;
}
