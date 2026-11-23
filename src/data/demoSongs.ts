import { ChordEvent, LyricLine, MelodyNote, Song } from '../types/karaoke';

interface RawBeatNote {
  /** Duration in beats */
  beats: number;
  /** MIDI note number, or null for rest */
  midi: number | null;
  lyric: string;
}

interface RawBeatChord {
  beats: number;
  notes: number[];
  bass?: number;
}

interface RawPhrase {
  startBeat: number;
  endBeat: number;
  text: string;
}

function buildFromBeats(
  bpm: number,
  leadInBeats: number,
  rawNotes: RawBeatNote[],
  rawChords: RawBeatChord[],
  rawPhrases: RawPhrase[],
): { notes: MelodyNote[]; chords: ChordEvent[]; lyrics: LyricLine[]; duration: number } {
  const secPerBeat = 60 / bpm;
  const notes: MelodyNote[] = [];
  let cursor = leadInBeats;

  for (const item of rawNotes) {
    if (item.midi !== null) {
      notes.push({
        start: cursor * secPerBeat,
        duration: Math.max(0.12, item.beats * secPerBeat * 0.92),
        midi: item.midi,
        lyric: item.lyric,
      });
    }
    cursor += item.beats;
  }

  const chords: ChordEvent[] = [];
  let chordCursor = leadInBeats;
  for (const c of rawChords) {
    chords.push({
      start: chordCursor * secPerBeat,
      duration: c.beats * secPerBeat,
      notes: c.notes,
      bass: c.bass,
    });
    chordCursor += c.beats;
  }

  const lyrics: LyricLine[] = rawPhrases.map((p) => ({
    start: (leadInBeats + p.startBeat) * secPerBeat,
    end: (leadInBeats + p.endBeat) * secPerBeat,
    text: p.text,
  }));

  const duration = (Math.max(cursor, chordCursor) + 2.5) * secPerBeat;
  return { notes, chords, lyrics, duration };
}

// 1. Parabéns pra Você (F Maior — 108 BPM)
const parabens = buildFromBeats(
  108,
  2,
  [
    // Pa-ra-béns pra vo-cê
    { beats: 0.75, midi: 60, lyric: 'Pa-' },
    { beats: 0.25, midi: 60, lyric: 'ra-' },
    { beats: 1.0, midi: 62, lyric: 'béns' },
    { beats: 1.0, midi: 60, lyric: 'pra' },
    { beats: 1.0, midi: 65, lyric: 'vo-' },
    { beats: 2.0, midi: 64, lyric: 'cê' },
    // Nes-ta da-ta que-ri-da
    { beats: 0.75, midi: 60, lyric: 'Nes-' },
    { beats: 0.25, midi: 60, lyric: 'ta' },
    { beats: 1.0, midi: 62, lyric: 'da-' },
    { beats: 1.0, midi: 60, lyric: 'ta' },
    { beats: 1.0, midi: 67, lyric: 'que-' },
    { beats: 2.0, midi: 65, lyric: 'ri-da' },
    // Mui-tas fe-li-ci-da-des
    { beats: 0.75, midi: 60, lyric: 'Mui-' },
    { beats: 0.25, midi: 60, lyric: 'tas' },
    { beats: 1.0, midi: 72, lyric: 'fe-' },
    { beats: 1.0, midi: 69, lyric: 'li-' },
    { beats: 1.0, midi: 65, lyric: 'ci-' },
    { beats: 1.0, midi: 64, lyric: 'da-' },
    { beats: 1.5, midi: 62, lyric: 'des' },
    { beats: 0.5, midi: null, lyric: '' },
    // Mui-tos a-nos de vi-da
    { beats: 0.75, midi: 70, lyric: 'Mui-' },
    { beats: 0.25, midi: 70, lyric: 'tos' },
    { beats: 1.0, midi: 69, lyric: 'a-' },
    { beats: 1.0, midi: 65, lyric: 'nos' },
    { beats: 1.0, midi: 67, lyric: 'de' },
    { beats: 2.5, midi: 65, lyric: 'vi-da!' },
  ],
  [
    { beats: 1, notes: [53, 57, 60], bass: 41 },
    { beats: 3, notes: [53, 57, 60], bass: 41 },
    { beats: 3, notes: [52, 55, 60], bass: 36 },
    { beats: 3, notes: [52, 55, 60], bass: 36 },
    { beats: 3, notes: [53, 57, 60], bass: 41 },
    { beats: 3, notes: [53, 57, 60], bass: 41 },
    { beats: 3, notes: [53, 58, 62], bass: 46 },
    { beats: 2.5, notes: [53, 58, 62], bass: 46 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 1, notes: [52, 55, 58], bass: 36 },
    { beats: 3, notes: [53, 57, 60], bass: 41 },
  ],
  [
    { startBeat: 0, endBeat: 6, text: 'Parabéns pra você' },
    { startBeat: 6, endBeat: 12, text: 'Nesta data querida' },
    { startBeat: 12, endBeat: 18.5, text: 'Muitas felicidades' },
    { startBeat: 19, endBeat: 25.5, text: 'Muitos anos de vida!' },
  ],
);

// 2. Brilha, Brilha, Estrelinha (C Maior — 100 BPM)
const brilhaEstrelinha = buildFromBeats(
  100,
  2,
  [
    // Bri-lha, bri-lha, es-tre-li-nha
    { beats: 1, midi: 60, lyric: 'Bri-' },
    { beats: 1, midi: 60, lyric: 'lha' },
    { beats: 1, midi: 67, lyric: 'bri-' },
    { beats: 1, midi: 67, lyric: 'lha' },
    { beats: 1, midi: 69, lyric: 'es-' },
    { beats: 1, midi: 69, lyric: 'tre-' },
    { beats: 2, midi: 67, lyric: 'li-nha' },
    // Que-ro ver vo-cê bri-lhar
    { beats: 1, midi: 65, lyric: 'Que-' },
    { beats: 1, midi: 65, lyric: 'ro' },
    { beats: 1, midi: 64, lyric: 'ver' },
    { beats: 1, midi: 64, lyric: 'vo-' },
    { beats: 1, midi: 62, lyric: 'cê' },
    { beats: 1, midi: 62, lyric: 'bri-' },
    { beats: 2, midi: 60, lyric: 'lhar' },
    // Lá no al-to lá no céu
    { beats: 1, midi: 67, lyric: 'Lá' },
    { beats: 1, midi: 67, lyric: 'no' },
    { beats: 1, midi: 65, lyric: 'al-' },
    { beats: 1, midi: 65, lyric: 'to' },
    { beats: 1, midi: 64, lyric: 'lá' },
    { beats: 1, midi: 64, lyric: 'no' },
    { beats: 2, midi: 62, lyric: 'céu' },
    // Num de-se-nho de cor-dél
    { beats: 1, midi: 67, lyric: 'Num' },
    { beats: 1, midi: 67, lyric: 'de-' },
    { beats: 1, midi: 65, lyric: 'se-' },
    { beats: 1, midi: 65, lyric: 'nho' },
    { beats: 1, midi: 64, lyric: 'de' },
    { beats: 1, midi: 64, lyric: 'cor-' },
    { beats: 2, midi: 62, lyric: 'del' },
    // Bri-lha, bri-lha, es-tre-li-nha
    { beats: 1, midi: 60, lyric: 'Bri-' },
    { beats: 1, midi: 60, lyric: 'lha' },
    { beats: 1, midi: 67, lyric: 'bri-' },
    { beats: 1, midi: 67, lyric: 'lha' },
    { beats: 1, midi: 69, lyric: 'es-' },
    { beats: 1, midi: 69, lyric: 'tre-' },
    { beats: 2, midi: 67, lyric: 'li-nha' },
    // Que-ro ver vo-cê bri-lhar
    { beats: 1, midi: 65, lyric: 'Que-' },
    { beats: 1, midi: 65, lyric: 'ro' },
    { beats: 1, midi: 64, lyric: 'ver' },
    { beats: 1, midi: 64, lyric: 'vo-' },
    { beats: 1, midi: 62, lyric: 'cê' },
    { beats: 1, midi: 62, lyric: 'bri-' },
    { beats: 2.5, midi: 60, lyric: 'lhar!' },
  ],
  [
    { beats: 4, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [50, 55, 59], bass: 43 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [50, 55, 59], bass: 43 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [50, 55, 59], bass: 43 },
    { beats: 4, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [53, 57, 60], bass: 41 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [50, 55, 59], bass: 43 },
    { beats: 2.5, notes: [48, 52, 55], bass: 36 },
  ],
  [
    { startBeat: 0, endBeat: 8, text: 'Brilha, brilha, estrelinha' },
    { startBeat: 8, endBeat: 16, text: 'Quero ver você brilhar' },
    { startBeat: 16, endBeat: 24, text: 'Lá no alto, lá no céu' },
    { startBeat: 24, endBeat: 32, text: 'Num desenho de cordel' },
    { startBeat: 32, endBeat: 40, text: 'Brilha, brilha, estrelinha' },
    { startBeat: 40, endBeat: 48.5, text: 'Quero ver você brilhar!' },
  ],
);

// 3. Ciranda, Cirandinha (C Maior — 112 BPM)
const ciranda = buildFromBeats(
  112,
  2,
  [
    // Ci-ran-da, ci-ran-di-nha
    { beats: 0.5, midi: 60, lyric: 'Ci-' },
    { beats: 1.0, midi: 64, lyric: 'ran-' },
    { beats: 0.5, midi: 67, lyric: 'da,' },
    { beats: 0.5, midi: 67, lyric: 'ci-' },
    { beats: 1.0, midi: 69, lyric: 'ran-' },
    { beats: 0.5, midi: 67, lyric: 'di-' },
    { beats: 2.0, midi: 64, lyric: 'nha' },
    // Va-mos to-dos ci-ran-dar
    { beats: 0.5, midi: 62, lyric: 'Va-' },
    { beats: 1.0, midi: 65, lyric: 'mos' },
    { beats: 0.5, midi: 64, lyric: 'to-' },
    { beats: 1.0, midi: 62, lyric: 'dos' },
    { beats: 0.5, midi: 60, lyric: 'ci-' },
    { beats: 0.5, midi: 62, lyric: 'ran-' },
    { beats: 2.0, midi: 64, lyric: 'dar' },
    // Va-mos dar a mei-a vol-ta
    { beats: 0.5, midi: 60, lyric: 'Va-' },
    { beats: 1.0, midi: 64, lyric: 'mos' },
    { beats: 0.5, midi: 67, lyric: 'dar' },
    { beats: 0.5, midi: 67, lyric: 'a' },
    { beats: 1.0, midi: 69, lyric: 'mei-' },
    { beats: 0.5, midi: 67, lyric: 'a' },
    { beats: 2.0, midi: 64, lyric: 'vol-ta' },
    // Vol-ta e mei-a va-mos dar
    { beats: 0.5, midi: 62, lyric: 'Vol-' },
    { beats: 1.0, midi: 65, lyric: 'ta e' },
    { beats: 0.5, midi: 64, lyric: 'mei-' },
    { beats: 1.0, midi: 62, lyric: 'a' },
    { beats: 0.5, midi: 59, lyric: 'va-' },
    { beats: 0.5, midi: 62, lyric: 'mos' },
    { beats: 2.0, midi: 60, lyric: 'dar!' },
    // O a-nel que tu me des-te
    { beats: 0.5, midi: 67, lyric: 'O a-' },
    { beats: 1.0, midi: 67, lyric: 'nel' },
    { beats: 0.5, midi: 69, lyric: 'que' },
    { beats: 1.0, midi: 67, lyric: 'tu' },
    { beats: 0.5, midi: 65, lyric: 'me' },
    { beats: 0.5, midi: 64, lyric: 'des-' },
    { beats: 2.0, midi: 62, lyric: 'te' },
    // E-ra vi-dro e se que-brou
    { beats: 0.5, midi: 65, lyric: 'E-' },
    { beats: 1.0, midi: 65, lyric: 'ra' },
    { beats: 0.5, midi: 67, lyric: 'vi-' },
    { beats: 1.0, midi: 65, lyric: 'dro e' },
    { beats: 0.5, midi: 64, lyric: 'se' },
    { beats: 0.5, midi: 62, lyric: 'que-' },
    { beats: 2.5, midi: 60, lyric: 'brou!' },
  ],
  [
    { beats: 6, notes: [48, 52, 55], bass: 36 },
    { beats: 4, notes: [50, 55, 59], bass: 43 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 6, notes: [48, 52, 55], bass: 36 },
    { beats: 4, notes: [50, 55, 59], bass: 43 },
    { beats: 2, notes: [48, 52, 55], bass: 36 },
    { beats: 4, notes: [48, 52, 55], bass: 36 },
    { beats: 2, notes: [50, 55, 59], bass: 43 },
    { beats: 4, notes: [53, 57, 60], bass: 41 },
    { beats: 2.5, notes: [48, 52, 55], bass: 36 },
  ],
  [
    { startBeat: 0, endBeat: 6, text: 'Ciranda, cirandinha' },
    { startBeat: 6, endBeat: 12, text: 'Vamos todos cirandar' },
    { startBeat: 12, endBeat: 18, text: 'Vamos dar a meia volta' },
    { startBeat: 18, endBeat: 24, text: 'Volta e meia vamos dar!' },
    { startBeat: 24, endBeat: 30, text: 'O anel que tu me deste' },
    { startBeat: 30, endBeat: 36.5, text: 'Era vidro e se quebrou!' },
  ],
);

// 4. Hino à Alegria — Beethoven (D Maior — 114 BPM)
const odeToJoy = buildFromBeats(
  114,
  2,
  [
    // Can-ta o mun-do em har-mo-ni-a
    { beats: 1, midi: 66, lyric: 'Can-' },
    { beats: 1, midi: 66, lyric: 'ta o' },
    { beats: 1, midi: 67, lyric: 'mun-' },
    { beats: 1, midi: 69, lyric: 'do em' },
    { beats: 1, midi: 69, lyric: 'har-' },
    { beats: 1, midi: 67, lyric: 'mo-' },
    { beats: 1, midi: 66, lyric: 'ni-' },
    { beats: 1, midi: 64, lyric: 'a' },
    // Sol-ta a voz com a-le-gri-a
    { beats: 1, midi: 62, lyric: 'Sol-' },
    { beats: 1, midi: 62, lyric: 'ta a' },
    { beats: 1, midi: 64, lyric: 'voz' },
    { beats: 1, midi: 66, lyric: 'com' },
    { beats: 1.5, midi: 66, lyric: 'a-le-' },
    { beats: 0.5, midi: 64, lyric: 'gri-' },
    { beats: 2, midi: 64, lyric: 'a' },
    // Nes-te pal-co de luz e som
    { beats: 1, midi: 66, lyric: 'Nes-' },
    { beats: 1, midi: 66, lyric: 'te' },
    { beats: 1, midi: 67, lyric: 'pal-' },
    { beats: 1, midi: 69, lyric: 'co' },
    { beats: 1, midi: 69, lyric: 'de' },
    { beats: 1, midi: 67, lyric: 'luz' },
    { beats: 1, midi: 66, lyric: 'e' },
    { beats: 1, midi: 64, lyric: 'som' },
    // Va-mos to-dos can-tar no tom
    { beats: 1, midi: 62, lyric: 'Va-' },
    { beats: 1, midi: 62, lyric: 'mos' },
    { beats: 1, midi: 64, lyric: 'to-' },
    { beats: 1, midi: 66, lyric: 'dos' },
    { beats: 1.5, midi: 64, lyric: 'can-tar' },
    { beats: 0.5, midi: 62, lyric: 'no' },
    { beats: 2, midi: 62, lyric: 'tom' },
    // Ponte clássica
    { beats: 1, midi: 64, lyric: 'So-' },
    { beats: 1, midi: 64, lyric: 'be a' },
    { beats: 1, midi: 66, lyric: 'no-' },
    { beats: 1, midi: 62, lyric: 'ta' },
    { beats: 1, midi: 64, lyric: 'bri-' },
    { beats: 0.5, midi: 66, lyric: 'lha o' },
    { beats: 0.5, midi: 67, lyric: 'cor-' },
    { beats: 1, midi: 66, lyric: 'a-' },
    { beats: 1, midi: 62, lyric: 'ção' },
    { beats: 1, midi: 64, lyric: 'Sen-' },
    { beats: 0.5, midi: 66, lyric: 'te a' },
    { beats: 0.5, midi: 67, lyric: 'mú-' },
    { beats: 1, midi: 66, lyric: 'si-' },
    { beats: 1, midi: 64, lyric: 'ca' },
    { beats: 1, midi: 62, lyric: 'na' },
    { beats: 1, midi: 64, lyric: 'ca-' },
    { beats: 2, midi: 57, lyric: 'nção!' },
    // Final triunfante
    { beats: 1, midi: 66, lyric: 'Can-' },
    { beats: 1, midi: 66, lyric: 'ta' },
    { beats: 1, midi: 67, lyric: 'for-' },
    { beats: 1, midi: 69, lyric: 'te' },
    { beats: 1, midi: 69, lyric: 'com' },
    { beats: 1, midi: 67, lyric: 'e-' },
    { beats: 1, midi: 66, lyric: 'mo-' },
    { beats: 1, midi: 64, lyric: 'ção' },
    { beats: 1, midi: 62, lyric: 'No-' },
    { beats: 1, midi: 62, lyric: 'ta' },
    { beats: 1, midi: 64, lyric: 'cem' },
    { beats: 1, midi: 66, lyric: 'na' },
    { beats: 1.5, midi: 64, lyric: 'a-fi-' },
    { beats: 0.5, midi: 62, lyric: 'na-' },
    { beats: 2.5, midi: 62, lyric: 'ção!' },
  ],
  [
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4, notes: [49, 55, 57], bass: 45 },
    { beats: 4, notes: [50, 54, 57], bass: 38 },
    { beats: 4.5, notes: [50, 54, 57], bass: 38 },
  ],
  [
    { startBeat: 0, endBeat: 8, text: 'Canta o mundo em harmonia' },
    { startBeat: 8, endBeat: 16, text: 'Solta a voz com alegria' },
    { startBeat: 16, endBeat: 24, text: 'Neste palco de luz e som' },
    { startBeat: 24, endBeat: 32, text: 'Vamos todos cantar no tom' },
    { startBeat: 32, endBeat: 40, text: 'Sobe a nota, brilha o coração' },
    { startBeat: 40, endBeat: 48, text: 'Sente a música na canção!' },
    { startBeat: 48, endBeat: 56, text: 'Canta forte com emoção' },
    { startBeat: 56, endBeat: 64.5, text: 'Nota cem na afinação!' },
  ],
);

// 5. Bella Ciao (A Menor — 126 BPM)
const bellaCiao = buildFromBeats(
  126,
  2,
  [
    // U-na mat-ti-na mi so-no al-za-to
    { beats: 0.5, midi: 64, lyric: 'U-' },
    { beats: 0.5, midi: 69, lyric: 'na' },
    { beats: 0.5, midi: 71, lyric: 'mat-' },
    { beats: 0.5, midi: 72, lyric: 'ti-' },
    { beats: 1.5, midi: 69, lyric: 'na' },
    { beats: 0.5, midi: null, lyric: '' },
    { beats: 0.5, midi: 64, lyric: 'mi' },
    { beats: 0.5, midi: 69, lyric: 'so-' },
    { beats: 0.5, midi: 71, lyric: 'no al-' },
    { beats: 0.5, midi: 72, lyric: 'za-' },
    { beats: 1.5, midi: 69, lyric: 'to' },
    { beats: 0.5, midi: null, lyric: '' },
    // O bel-la ciao, bel-la ciao, bel-la ciao ciao ciao
    { beats: 0.5, midi: 64, lyric: 'O' },
    { beats: 0.5, midi: 69, lyric: 'bel-' },
    { beats: 0.5, midi: 71, lyric: 'la' },
    { beats: 1.0, midi: 72, lyric: 'ciao,' },
    { beats: 0.5, midi: 71, lyric: 'bel-' },
    { beats: 0.5, midi: 69, lyric: 'la' },
    { beats: 1.0, midi: 72, lyric: 'ciao,' },
    { beats: 0.5, midi: 71, lyric: 'bel-' },
    { beats: 0.5, midi: 69, lyric: 'la' },
    { beats: 1.0, midi: 76, lyric: 'ciao' },
    { beats: 1.0, midi: 76, lyric: 'ciao' },
    { beats: 2.0, midi: 76, lyric: 'ciao!' },
    // U-na mat-ti-na mi so-no al-za-to
    { beats: 0.5, midi: 74, lyric: 'U-' },
    { beats: 0.5, midi: 76, lyric: 'na' },
    { beats: 0.5, midi: 77, lyric: 'mat-' },
    { beats: 0.5, midi: 77, lyric: 'ti-' },
    { beats: 1.5, midi: 77, lyric: 'na' },
    { beats: 0.5, midi: 77, lyric: 'e' },
    { beats: 0.5, midi: 76, lyric: 'ho' },
    { beats: 0.5, midi: 74, lyric: 'tro-' },
    { beats: 0.5, midi: 77, lyric: 'va-' },
    { beats: 1.5, midi: 76, lyric: 'to' },
    { beats: 1.0, midi: null, lyric: '' },
    // E ho tro-va-to l'in-va-sor
    { beats: 0.5, midi: 76, lyric: 'E' },
    { beats: 0.5, midi: 74, lyric: 'ho' },
    { beats: 0.5, midi: 72, lyric: 'tro-' },
    { beats: 1.0, midi: 71, lyric: 'va-' },
    { beats: 1.0, midi: 76, lyric: 'to' },
    { beats: 1.0, midi: 71, lyric: "l'in-" },
    { beats: 1.0, midi: 72, lyric: 'va-' },
    { beats: 2.5, midi: 69, lyric: 'sor!' },
  ],
  [
    { beats: 4, notes: [57, 60, 64], bass: 45 },
    { beats: 4, notes: [57, 60, 64], bass: 45 },
    { beats: 4, notes: [57, 60, 64], bass: 45 },
    { beats: 5.5, notes: [57, 60, 64], bass: 45 },
    { beats: 4, notes: [50, 53, 57], bass: 38 },
    { beats: 4, notes: [57, 60, 64], bass: 45 },
    { beats: 4, notes: [52, 56, 59], bass: 40 },
    { beats: 4, notes: [57, 60, 64], bass: 45 },
  ],
  [
    { startBeat: 0, endBeat: 8, text: 'Una mattina mi sono alzato' },
    { startBeat: 8, endBeat: 17.5, text: 'O bella ciao, bella ciao, bella ciao ciao ciao!' },
    { startBeat: 17.5, endBeat: 25.5, text: 'Una mattina mi sono alzato' },
    { startBeat: 25.5, endBeat: 33.5, text: "E ho trovato l'invasor!" },
  ],
);

// 6. Amazing Grace (G Maior — 84 BPM — Notas sustentadas para treinar afinação!)
const amazingGrace = buildFromBeats(
  84,
  2,
  [
    // A-ma-zing grace, how sweet the sound
    { beats: 1, midi: 62, lyric: 'A-' },
    { beats: 2, midi: 67, lyric: 'ma-' },
    { beats: 0.5, midi: 71, lyric: 'zing' },
    { beats: 0.5, midi: 67, lyric: '' },
    { beats: 2, midi: 71, lyric: 'grace,' },
    { beats: 1, midi: 69, lyric: 'how' },
    { beats: 2, midi: 67, lyric: 'sweet' },
    { beats: 1, midi: 64, lyric: 'the' },
    { beats: 2.5, midi: 62, lyric: 'sound' },
    { beats: 0.5, midi: null, lyric: '' },
    // That saved a wretch like me
    { beats: 1, midi: 62, lyric: 'That' },
    { beats: 2, midi: 67, lyric: 'saved' },
    { beats: 0.5, midi: 71, lyric: 'a' },
    { beats: 0.5, midi: 67, lyric: '' },
    { beats: 2, midi: 71, lyric: 'wretch' },
    { beats: 1, midi: 69, lyric: 'like' },
    { beats: 3.5, midi: 74, lyric: 'me' },
    { beats: 0.5, midi: null, lyric: '' },
    // I once was lost, but now am found
    { beats: 1, midi: 71, lyric: 'I' },
    { beats: 2, midi: 74, lyric: 'once' },
    { beats: 0.5, midi: 74, lyric: 'was' },
    { beats: 0.5, midi: 71, lyric: '' },
    { beats: 2, midi: 67, lyric: 'lost,' },
    { beats: 1, midi: 62, lyric: 'but' },
    { beats: 2, midi: 64, lyric: 'now' },
    { beats: 1, midi: 67, lyric: 'am' },
    { beats: 2.5, midi: 67, lyric: 'found' },
    { beats: 0.5, midi: null, lyric: '' },
    // Was blind, but now I see
    { beats: 1, midi: 62, lyric: 'Was' },
    { beats: 2, midi: 67, lyric: 'blind,' },
    { beats: 0.5, midi: 71, lyric: 'but' },
    { beats: 0.5, midi: 67, lyric: '' },
    { beats: 2, midi: 71, lyric: 'now' },
    { beats: 1, midi: 69, lyric: 'I' },
    { beats: 3.5, midi: 67, lyric: 'see' },
  ],
  [
    { beats: 6, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [55, 60, 64], bass: 48 },
    { beats: 4, notes: [55, 59, 62], bass: 43 },
    { beats: 6, notes: [55, 59, 62], bass: 43 },
    { beats: 5, notes: [54, 57, 62], bass: 38 },
    { beats: 6, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [55, 60, 64], bass: 48 },
    { beats: 4, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [52, 55, 59], bass: 40 },
    { beats: 3, notes: [54, 57, 62], bass: 38 },
    { beats: 4.5, notes: [55, 59, 62], bass: 43 },
  ],
  [
    { startBeat: 0, endBeat: 12.5, text: 'Amazing grace, how sweet the sound' },
    { startBeat: 13, endBeat: 23.5, text: 'That saved a wretch like me' },
    { startBeat: 24, endBeat: 36.5, text: 'I once was lost, but now am found' },
    { startBeat: 37, endBeat: 47.5, text: 'Was blind, but now I see' },
  ],
);

// 7. Alecrim Dourado (G Maior — 104 BPM)
const alecrim = buildFromBeats(
  104,
  2,
  [
    // A-le-crim, a-le-crim dou-ra-do
    { beats: 0.5, midi: 62, lyric: 'A-' },
    { beats: 0.5, midi: 67, lyric: 'le-' },
    { beats: 1.0, midi: 67, lyric: 'crim,' },
    { beats: 0.5, midi: 67, lyric: 'a-' },
    { beats: 0.5, midi: 69, lyric: 'le-' },
    { beats: 1.0, midi: 71, lyric: 'crim' },
    { beats: 0.5, midi: 69, lyric: 'dou-' },
    { beats: 0.5, midi: 67, lyric: 'ra-' },
    { beats: 1.5, midi: 69, lyric: 'do' },
    { beats: 0.5, midi: null, lyric: '' },
    // Que nas-ceu no cam-po sem ser se-me-a-do
    { beats: 0.5, midi: 62, lyric: 'Que' },
    { beats: 0.5, midi: 66, lyric: 'nas-' },
    { beats: 1.0, midi: 69, lyric: 'ceu' },
    { beats: 0.5, midi: 69, lyric: 'no' },
    { beats: 1.0, midi: 67, lyric: 'cam-' },
    { beats: 0.5, midi: 66, lyric: 'po' },
    { beats: 0.5, midi: 64, lyric: 'sem' },
    { beats: 0.5, midi: 66, lyric: 'ser' },
    { beats: 0.5, midi: 69, lyric: 'se-' },
    { beats: 0.5, midi: 66, lyric: 'me-' },
    { beats: 1.5, midi: 67, lyric: 'a-do' },
    { beats: 0.5, midi: null, lyric: '' },
    // Foi meu a-mor
    { beats: 0.5, midi: 71, lyric: 'Foi' },
    { beats: 0.5, midi: 71, lyric: 'meu' },
    { beats: 1.0, midi: 71, lyric: 'a-' },
    { beats: 1.5, midi: 74, lyric: 'mor' },
    // Que me dis-se as-sim
    { beats: 0.5, midi: 72, lyric: 'Que' },
    { beats: 0.5, midi: 71, lyric: 'me' },
    { beats: 0.5, midi: 69, lyric: 'dis-' },
    { beats: 0.5, midi: 67, lyric: 'se as-' },
    { beats: 1.5, midi: 69, lyric: 'sim' },
    { beats: 0.5, midi: null, lyric: '' },
    // Que a flor do cam-po é o a-le-crim!
    { beats: 0.5, midi: 69, lyric: 'Que a' },
    { beats: 0.5, midi: 69, lyric: 'flor' },
    { beats: 0.5, midi: 71, lyric: 'do' },
    { beats: 1.0, midi: 72, lyric: 'cam-' },
    { beats: 0.5, midi: 71, lyric: 'po' },
    { beats: 0.5, midi: 69, lyric: 'é o' },
    { beats: 0.5, midi: 66, lyric: 'a-' },
    { beats: 0.5, midi: 69, lyric: 'le-' },
    { beats: 2.5, midi: 67, lyric: 'crim!' },
  ],
  [
    { beats: 4, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [54, 57, 62], bass: 38 },
    { beats: 4, notes: [54, 57, 62], bass: 38 },
    { beats: 4, notes: [55, 59, 62], bass: 43 },
    { beats: 3.5, notes: [55, 59, 62], bass: 43 },
    { beats: 4, notes: [54, 57, 62], bass: 38 },
    { beats: 3.5, notes: [55, 60, 64], bass: 48 },
    { beats: 3.5, notes: [55, 59, 62], bass: 43 },
  ],
  [
    { startBeat: 0, endBeat: 6.5, text: 'Alecrim, alecrim dourado' },
    { startBeat: 7, endBeat: 14.5, text: 'Que nasceu no campo sem ser semeado' },
    { startBeat: 15, endBeat: 22, text: 'Foi meu amor que me disse assim' },
    { startBeat: 22.5, endBeat: 29.5, text: 'Que a flor do campo é o alecrim!' },
  ],
);

// 8. Cai, Cai, Balão (F Maior — 116 BPM)
const caiCaiBalao = buildFromBeats(
  116,
  2,
  [
    // Cai, cai, ba-lão, cai, cai, ba-lão
    { beats: 1.0, midi: 65, lyric: 'Cai,' },
    { beats: 1.0, midi: 65, lyric: 'cai,' },
    { beats: 0.5, midi: 64, lyric: 'ba-' },
    { beats: 1.5, midi: 62, lyric: 'lão,' },
    { beats: 1.0, midi: 65, lyric: 'cai,' },
    { beats: 1.0, midi: 65, lyric: 'cai,' },
    { beats: 0.5, midi: 64, lyric: 'ba-' },
    { beats: 1.5, midi: 62, lyric: 'lão' },
    // A-qui na mi-nha mão
    { beats: 0.5, midi: 65, lyric: 'A-' },
    { beats: 0.5, midi: 67, lyric: 'qui' },
    { beats: 0.5, midi: 69, lyric: 'na' },
    { beats: 0.5, midi: 67, lyric: 'mi-' },
    { beats: 0.5, midi: 65, lyric: 'nha' },
    { beats: 2.5, midi: 64, lyric: 'mão!' },
    { beats: 1.0, midi: null, lyric: '' },
    // Não cai não, não cai não, não cai não
    { beats: 0.5, midi: 60, lyric: 'Não' },
    { beats: 0.5, midi: 62, lyric: 'cai' },
    { beats: 1.0, midi: 64, lyric: 'não,' },
    { beats: 0.5, midi: 60, lyric: 'não' },
    { beats: 0.5, midi: 62, lyric: 'cai' },
    { beats: 1.0, midi: 64, lyric: 'não,' },
    { beats: 0.5, midi: 60, lyric: 'não' },
    { beats: 0.5, midi: 62, lyric: 'cai' },
    { beats: 1.0, midi: 64, lyric: 'não' },
    // Cai na ru-a do Sa-bão!
    { beats: 0.5, midi: 67, lyric: 'Cai' },
    { beats: 0.5, midi: 67, lyric: 'na' },
    { beats: 0.5, midi: 65, lyric: 'ru-' },
    { beats: 0.5, midi: 64, lyric: 'a' },
    { beats: 0.5, midi: 62, lyric: 'do' },
    { beats: 0.5, midi: 64, lyric: 'Sa-' },
    { beats: 2.5, midi: 65, lyric: 'bão!' },
  ],
  [
    { beats: 4, notes: [53, 57, 60], bass: 41 },
    { beats: 4, notes: [53, 57, 60], bass: 41 },
    { beats: 2.5, notes: [53, 57, 60], bass: 41 },
    { beats: 3.5, notes: [52, 55, 60], bass: 36 },
    { beats: 6, notes: [52, 55, 60], bass: 36 },
    { beats: 3, notes: [52, 55, 58], bass: 36 },
    { beats: 2.5, notes: [53, 57, 60], bass: 41 },
  ],
  [
    { startBeat: 0, endBeat: 8, text: 'Cai, cai, balão, cai, cai, balão' },
    { startBeat: 8, endBeat: 13, text: 'Aqui na minha mão!' },
    { startBeat: 14, endBeat: 20, text: 'Não cai não, não cai não, não cai não' },
    { startBeat: 20, endBeat: 25.5, text: 'Cai na rua do Sabão!' },
  ],
);

// 9. Oh! Susana (G Maior — 116 BPM)
const ohSusana = buildFromBeats(
  116,
  2,
  [
    // Eu vi-nha lá do cam-po com o meu vio-lão na mão
    { beats: 0.5, midi: 67, lyric: 'Eu' },
    { beats: 0.5, midi: 69, lyric: 'vi-' },
    { beats: 1.0, midi: 71, lyric: 'nha' },
    { beats: 1.0, midi: 74, lyric: 'lá' },
    { beats: 1.5, midi: 74, lyric: 'do' },
    { beats: 0.5, midi: 76, lyric: 'cam-' },
    { beats: 1.0, midi: 74, lyric: 'po' },
    { beats: 1.0, midi: 71, lyric: 'com' },
    { beats: 1.5, midi: 67, lyric: 'meu' },
    { beats: 0.5, midi: 69, lyric: 'vio-' },
    { beats: 1.0, midi: 71, lyric: 'lão' },
    { beats: 1.0, midi: 71, lyric: 'na' },
    { beats: 1.0, midi: 69, lyric: 'mão' },
    { beats: 1.0, midi: 67, lyric: '' },
    { beats: 2.0, midi: 69, lyric: 'hey!' },
    // Can-tan-do es-sa mo-di-nha pra a-le-grar o co-ra-ção
    { beats: 0.5, midi: 67, lyric: 'Can-' },
    { beats: 0.5, midi: 69, lyric: 'tan-' },
    { beats: 1.0, midi: 71, lyric: 'do' },
    { beats: 1.0, midi: 74, lyric: 'es-' },
    { beats: 1.5, midi: 74, lyric: 'sa' },
    { beats: 0.5, midi: 76, lyric: 'mo-' },
    { beats: 1.0, midi: 74, lyric: 'di-' },
    { beats: 1.0, midi: 71, lyric: 'nha' },
    { beats: 1.5, midi: 67, lyric: 'pra' },
    { beats: 0.5, midi: 69, lyric: 'a-' },
    { beats: 1.0, midi: 71, lyric: 'le-' },
    { beats: 1.0, midi: 71, lyric: 'grar' },
    { beats: 1.0, midi: 69, lyric: 'o' },
    { beats: 1.0, midi: 69, lyric: 'co-ra-' },
    { beats: 2.0, midi: 67, lyric: 'ção!' },
    // Oh Su-sa-na, não cho-re mais por mim
    { beats: 2.0, midi: 72, lyric: 'Oh' },
    { beats: 2.0, midi: 72, lyric: 'Su-' },
    { beats: 1.0, midi: 76, lyric: 'sa-' },
    { beats: 2.0, midi: 76, lyric: 'na,' },
    { beats: 1.0, midi: 76, lyric: 'não' },
    { beats: 1.0, midi: 74, lyric: 'cho-' },
    { beats: 1.0, midi: 74, lyric: 're' },
    { beats: 1.0, midi: 71, lyric: 'mais' },
    { beats: 1.0, midi: 67, lyric: 'por' },
    { beats: 2.5, midi: 69, lyric: 'mim!' },
    { beats: 0.5, midi: null, lyric: '' },
    // Que a noi-te é de fes-ta e a can-ção não tem mais fim!
    { beats: 0.5, midi: 67, lyric: 'Que a' },
    { beats: 0.5, midi: 69, lyric: 'noi-' },
    { beats: 1.0, midi: 71, lyric: 'te é' },
    { beats: 1.0, midi: 74, lyric: 'de' },
    { beats: 1.5, midi: 74, lyric: 'fes-' },
    { beats: 0.5, midi: 76, lyric: 'ta' },
    { beats: 1.0, midi: 74, lyric: 'e a' },
    { beats: 1.0, midi: 71, lyric: 'can-' },
    { beats: 1.5, midi: 67, lyric: 'ção' },
    { beats: 0.5, midi: 69, lyric: 'não' },
    { beats: 1.0, midi: 71, lyric: 'tem' },
    { beats: 1.0, midi: 71, lyric: 'mais' },
    { beats: 1.0, midi: 69, lyric: 'fim' },
    { beats: 2.5, midi: 67, lyric: 'não!' },
  ],
  [
    { beats: 12, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [54, 57, 62], bass: 38 },
    { beats: 12, notes: [55, 59, 62], bass: 43 },
    { beats: 1.5, notes: [54, 57, 62], bass: 38 },
    { beats: 1.5, notes: [55, 59, 62], bass: 43 },
    { beats: 8, notes: [55, 60, 64], bass: 48 },
    { beats: 4, notes: [55, 59, 62], bass: 43 },
    { beats: 3, notes: [54, 57, 62], bass: 38 },
    { beats: 11, notes: [55, 59, 62], bass: 43 },
    { beats: 1.5, notes: [54, 57, 62], bass: 38 },
    { beats: 2, notes: [55, 59, 62], bass: 43 },
  ],
  [
    { startBeat: 0, endBeat: 15, text: 'Eu vinha lá do campo com meu violão na mão' },
    { startBeat: 15, endBeat: 30, text: 'Cantando essa modinha pra alegrar o coração!' },
    { startBeat: 30, endBeat: 44.5, text: 'Oh Susana, não chore mais por mim!' },
    { startBeat: 45, endBeat: 58.5, text: 'Que a noite é de festa e a canção não tem mais fim!' },
  ],
);

export const DEMO_SONGS: Song[] = [
  {
    id: 'parabens-pra-voce',
    title: 'Parabéns pra Você',
    artist: 'Tradicional Brasileiro',
    genre: 'Clássico / Festa',
    difficulty: 'Fácil',
    source: 'demo',
    bpm: 108,
    baseKeyIndex: 5, // F
    mode: 'Maior',
    accentFrom: '#ff2e93',
    accentTo: '#ff8a00',
    description: 'Curta, famosa e perfeita para testar seu microfone e aquecer a voz.',
    ...parabens,
  },
  {
    id: 'brilha-estrelinha',
    title: 'Brilha, Brilha, Estrelinha',
    artist: 'Tradicional / Mozart',
    genre: 'Melodia Clássica',
    difficulty: 'Fácil',
    source: 'demo',
    bpm: 100,
    baseKeyIndex: 0, // C
    mode: 'Maior',
    accentFrom: '#06b6d4',
    accentTo: '#6366f1',
    description: 'Notas claras em Dó Maior, ideal para treinar intervalos limpos e buscar nota 100.',
    ...brilhaEstrelinha,
  },
  {
    id: 'alecrim-dourado',
    title: 'Alecrim Dourado',
    artist: 'Folclore Brasileiro',
    genre: 'Folclore BR',
    difficulty: 'Fácil',
    source: 'demo',
    bpm: 104,
    baseKeyIndex: 7, // G
    mode: 'Maior',
    accentFrom: '#10b981',
    accentTo: '#06b6d4',
    description: 'Clássico popular brasileiro com ritmo leve e melodia envolvente.',
    ...alecrim,
  },
  {
    id: 'ciranda-cirandinha',
    title: 'Ciranda, Cirandinha',
    artist: 'Folclore Brasileiro',
    genre: 'Folclore BR',
    difficulty: 'Fácil',
    source: 'demo',
    bpm: 112,
    baseKeyIndex: 0, // C
    mode: 'Maior',
    accentFrom: '#f59e0b',
    accentTo: '#ec4899',
    description: 'Andamento animado e frases curtas para cantar junto com a galera.',
    ...ciranda,
  },
  {
    id: 'hino-a-alegria',
    title: 'Hino à Alegria (Ode to Joy)',
    artist: 'L. van Beethoven',
    genre: 'Clássico / Coral',
    difficulty: 'Médio',
    source: 'demo',
    bpm: 114,
    baseKeyIndex: 2, // D
    mode: 'Maior',
    accentFrom: '#8b5cf6',
    accentTo: '#06b6d4',
    description: 'Melodia épica adaptada em português com subida emocionante na ponte.',
    ...odeToJoy,
  },
  {
    id: 'bella-ciao',
    title: 'Bella Ciao',
    artist: 'Folclore Italiano',
    genre: 'Folk / Agito',
    difficulty: 'Médio',
    source: 'demo',
    bpm: 126,
    baseKeyIndex: 9, // A
    mode: 'Menor',
    accentFrom: '#ef4444',
    accentTo: '#a855f7',
    description: 'Tom menor marcante, tempo acelerado e saltos melódicos desafiadores.',
    ...bellaCiao,
  },
  {
    id: 'amazing-grace',
    title: 'Amazing Grace',
    artist: 'Tradicional Gospel',
    genre: 'Gospel / Soul',
    difficulty: 'Difícil',
    source: 'demo',
    bpm: 84,
    baseKeyIndex: 7, // G
    mode: 'Maior',
    accentFrom: '#3b82f6',
    accentTo: '#ec4899',
    description: 'Notas longas e sustentadas: o teste definitivo de fôlego e controle de afinação.',
    ...amazingGrace,
  },
  {
    id: 'cai-cai-balao',
    title: 'Cai, Cai, Balão',
    artist: 'Folclore Brasileiro',
    genre: 'Festa Junina / BR',
    difficulty: 'Fácil',
    source: 'demo',
    bpm: 116,
    baseKeyIndex: 5, // F
    mode: 'Maior',
    accentFrom: '#f97316',
    accentTo: '#ef4444',
    description: 'Clássico junino super animado com sincronia 100% travada nota por nota.',
    ...caiCaiBalao,
  },
  {
    id: 'oh-susana',
    title: 'Oh! Susana',
    artist: 'Tradicional Folk',
    genre: 'Country / Folk',
    difficulty: 'Médio',
    source: 'demo',
    bpm: 116,
    baseKeyIndex: 7, // G
    mode: 'Maior',
    accentFrom: '#eab308',
    accentTo: '#10b981',
    description: 'Ritmo alegre, refrão marcante e letra em português 100% sincronizada.',
    ...ohSusana,
  },
];
