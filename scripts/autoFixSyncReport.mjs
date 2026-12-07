import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchStudioPlaybackCandidates } from '../server/playbackSearch.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OVERRIDES_PATH = path.join(ROOT_DIR, 'src/data/songSyncOverrides.json');
const BOT_MARKER = '<!-- karaoque-auto-sync-bot -->';

const LIVE_REGEX =
  /ao vivo|\blive\b|acustico|acústico|unplugged|\bdvd\b|mtv|quero ouvir|palmas|aplausos|turn[eê]|\btour\b|pocket show/i;
const TIME_TAG_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const META_HEADER_REGEX = /^\s*\[(ti|ar|al|au|by|length|re|ve|tool|id|offset):[^\]]*\]\s*$/i;
const NON_SINGABLE_REGEX =
  /^(?:[\s♪♫♬♩•·\-_.~*+=|/\\()[\]{}:;,!?]+|(?:compositor|composi[çc][ãa]o|letra|produ[çc][ãa]o|lyrics?\s*by|music\s*by|synced\s*by)\s*:.*|(?:\(|\[)?\s*(?:instrumental|intro|solo|outro|fim|pausa)\s*(?:\)|\])?)$/i;

function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(e|and|feat|ft)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function similarityScore(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.78;
  const wordsA = new Set(na.split(' '));
  const wordsB = new Set(nb.split(' '));
  let hits = 0;
  for (const w of wordsA) {
    if (w.length > 1 && wordsB.has(w)) hits++;
  }
  return hits / Math.max(1, Math.min(wordsA.size, wordsB.size));
}

function analyzeLrcQuality(rawText, expectedDurationSec) {
  const lines = String(rawText ?? '').trim().split(/\r?\n/);
  let prevSingle = null;
  let singleCount = 0;
  let outOfOrderCount = 0;
  const timestamps = [];

  for (const line of lines) {
    if (META_HEADER_REGEX.test(line)) continue;
    const matches = [...line.matchAll(TIME_TAG_REGEX)];
    if (matches.length === 0) continue;
    const text = line.replace(TIME_TAG_REGEX, ' ').replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, ' ').trim();
    if (!text || NON_SINGABLE_REGEX.test(text)) continue;

    for (const m of matches) {
      const fracRaw = m[3] ?? '0';
      const frac =
        fracRaw.length === 3
          ? parseInt(fracRaw, 10) / 1000
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) / 100
            : parseInt(fracRaw, 10) / 10;
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac;
      timestamps.push(sec);
      if (matches.length === 1) {
        singleCount++;
        if (prevSingle !== null && sec < prevSingle - 0.5) outOfOrderCount++;
        prevSingle = sec;
      }
    }
  }

  if (timestamps.length < 6) {
    return { score: -80, outOfOrderCount: 99, lineCount: timestamps.length, isReliable: false, firstSec: 0, lastSec: 0 };
  }

  timestamps.sort((a, b) => a - b);
  const firstSec = timestamps[0];
  const lastSec = timestamps[timestamps.length - 1];
  let dupes = 0;
  for (let i = 1; i < timestamps.length; i++) {
    if (Math.abs(timestamps[i] - timestamps[i - 1]) < 0.08) dupes++;
  }

  let score = 0;
  if (outOfOrderCount === 0) score += 18;
  else if (outOfOrderCount === 1 && singleCount >= 15) score -= 10;
  else score -= Math.min(90, 35 + outOfOrderCount * 14);

  const dupRatio = dupes / timestamps.length;
  if (dupRatio > 0.15) score -= 50;
  else if (dupes === 0) score += 8;

  if (timestamps.length >= 16) score += 12;
  else if (timestamps.length < 8) score -= 35;

  let covOk = true;
  if (expectedDurationSec && expectedDurationSec >= 60) {
    const cov = lastSec / expectedDurationSec;
    const trailingGap = expectedDurationSec - lastSec;
    if (lastSec > expectedDurationSec + 16) {
      score -= 48;
      covOk = false;
    } else if (trailingGap > 75 && cov < 0.78) {
      score -= 52;
      covOk = false;
    } else if (cov < 0.5) {
      score -= 48;
      covOk = false;
    } else if (cov >= 0.72 && cov <= 1.03 && trailingGap <= 65) {
      score += 22;
    } else if (cov >= 0.55) {
      score += 4;
    }
  }

  const isReliable = timestamps.length >= 8 && outOfOrderCount <= 1 && dupRatio <= 0.15 && covOk;
  return { score, outOfOrderCount, lineCount: timestamps.length, isReliable, firstSec, lastSec };
}

async function checkYouTubeEmbeddable(videoId) {
  if (!videoId) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'pt', gl: 'BR' } },
        videoId,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const ps = data?.playabilityStatus;
      if (ps?.status === 'OK' && ps?.playableInEmbed !== false) {
        return true;
      }
      if (ps?.status === 'ERROR' || ps?.playableInEmbed === false) {
        return false;
      }
    }
  } catch {
    // Fallback to oEmbed below
  }
  try {
    const oe = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
    );
    return oe.ok;
  } catch {
    return true;
  }
}

async function safeFetchJson(url, headers = {}) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchStudioMetadataDuration(title, artist) {
  const q = encodeURIComponent(`${title} ${artist}`.trim());
  const json = await safeFetchJson(
    `https://itunes.apple.com/search?term=${q}&media=music&entity=song&limit=10&country=BR`,
  );
  const results = Array.isArray(json?.results) ? json.results : [];
  const wantsLive = LIVE_REGEX.test(title);
  let best = null;
  let bestScore = 0.45;
  for (const r of results) {
    const tSim = similarityScore(title, r.trackName);
    const aSim = similarityScore(artist, r.artistName);
    const liveAdj = !wantsLive && LIVE_REGEX.test(r.trackName ?? '') ? -0.2 : 0;
    const score = tSim * 0.65 + aSim * 0.35 + liveAdj;
    if (score > bestScore && r.trackTimeMillis >= 60000) {
      bestScore = score;
      best = r.trackTimeMillis / 1000;
    }
  }
  return best;
}

async function fetchLrcCandidates(title, artist, refDuration) {
  const headers = { 'Lrclib-Client': 'KaraOque-AutoSync/1.0 (https://karaoque-xi.vercel.app)' };
  const cleanTitle = title.replace(/\(.*?\)/g, '').trim() || title;
  const shortArtist = (artist.split('&')[0] ?? artist).split(',')[0]?.trim() ?? '';

  const structuredParams = new URLSearchParams({ track_name: cleanTitle });
  if (shortArtist) structuredParams.set('artist_name', shortArtist);

  const exactParams = new URLSearchParams({ track_name: cleanTitle, artist_name: shortArtist });
  if (refDuration && refDuration >= 60) exactParams.set('duration', String(Math.round(refDuration)));

  const [structured, broad, exact] = await Promise.all([
    safeFetchJson(`https://lrclib.net/api/search?${structuredParams.toString()}`, headers),
    safeFetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${shortArtist}`)}`, headers),
    shortArtist
      ? safeFetchJson(`https://lrclib.net/api/get?${exactParams.toString()}`, headers)
      : Promise.resolve(null),
  ]);

  const byId = new Map();
  for (const list of [exact ? [exact] : [], structured ?? [], broad ?? []]) {
    if (!Array.isArray(list)) continue;
    for (const rec of list) {
      if (rec && typeof rec.id === 'number' && !rec.instrumental && rec.syncedLyrics && (rec.duration ?? 180) >= 60) {
        if (!byId.has(rec.id)) byId.set(rec.id, rec);
      }
    }
  }
  return [...byId.values()];
}

function extractReportPayloadsFromText(text) {
  if (!text || text.includes(BOT_MARKER)) return [];
  const payloads = [];
  const regex = /```json\s*([\s\S]*?)```/g;
  for (const m of text.matchAll(regex)) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && typeof parsed === 'object' && parsed.songTitle && parsed.issueType) {
        payloads.push(parsed);
      }
    } catch {
      // ignore non-report json blocks
    }
  }
  return payloads;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(val * 10) / 10;
}

function formatSec(sec) {
  if (!Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} (${s}s)`;
}

async function evaluateAndProposeFix(reports, issueNumber) {
  const latest = reports[reports.length - 1];
  const { songTitle, songArtist, songKey } = latest;
  const targetWantsLive = LIVE_REGEX.test(songTitle);

  const videoReportCounts = new Map();
  const badVideoIds = new Set();
  const badLrcIds = new Set();
  const suggestedDelays = [];
  const issueTypes = new Set();

  for (const rep of reports) {
    issueTypes.add(rep.issueType);
    if (rep.youtubeVideoId) {
      const cnt = (videoReportCounts.get(rep.youtubeVideoId) ?? 0) + 1;
      videoReportCounts.set(rep.youtubeVideoId, cnt);
      if (rep.issueType === 'wrong_playback' || cnt >= 2) {
        badVideoIds.add(rep.youtubeVideoId);
      }
    }
    if (rep.lrcId && (rep.issueType === 'wrong_lyrics' || rep.issueType === 'lyrics_out_of_order')) {
      badLrcIds.add(Number(rep.lrcId));
    }
    if (typeof rep.suggestedDelaySec === 'number' && Number.isFinite(rep.suggestedDelaySec) && Math.abs(rep.suggestedDelaySec) >= 0.1) {
      suggestedDelays.push(rep.suggestedDelaySec);
    }
  }

  const isPureTimingIssue =
    [...issueTypes].every((t) => t === 'lyrics_early' || t === 'lyrics_late') &&
    suggestedDelays.length > 0;

  const shortArtist = (songArtist.split('&')[0] ?? songArtist).split('/')[0]?.trim() ?? songArtist;
  const itunesDur = await fetchStudioMetadataDuration(songTitle, shortArtist);
  const lrcRecords = await fetchLrcCandidates(
    songTitle,
    shortArtist,
    itunesDur ?? latest.lrcDurationSec ?? latest.playbackDurationSec,
  );

  const rankedLrcs = lrcRecords
    .map((rec) => {
      const ownDur = rec.duration && rec.duration >= 60 ? rec.duration : itunesDur;
      const quality = analyzeLrcQuality(rec.syncedLyrics, ownDur);
      const selfInconsistent =
        rec.duration &&
        rec.duration >= 60 &&
        rec.duration - quality.lastSec > 75 &&
        quality.lastSec / rec.duration < 0.78;
      const effectiveQuality = selfInconsistent
        ? { ...quality, score: quality.score - 35, isReliable: false }
        : quality;
      const isLive = LIVE_REGEX.test(`${rec.trackName} ${rec.albumName ?? ''}`);
      const titleSim = similarityScore(songTitle, rec.trackName.replace(/\(.*?\)/g, ''));
      const artistSim = similarityScore(shortArtist, rec.artistName);
      let score = effectiveQuality.score;
      if (titleSim >= 0.85) score += 38;
      else if (titleSim >= 0.65) score += 20;
      else score -= 70;
      if (artistSim >= 0.65) score += 28;
      else if (artistSim >= 0.35) score += 12;
      else score -= 45;
      if (!targetWantsLive) score += isLive ? -14 : 12;
      if (badLrcIds.has(rec.id)) score -= 120;
      return { rec, quality: effectiveQuality, isLive, score };
    })
    .filter((x) => x.quality.lineCount >= 6)
    .sort((a, b) => b.score - a.score);

  const reliableLrcs = rankedLrcs.filter((r) => r.quality.isReliable && r.score >= 10);
  const onlyLiveOfficialRelease =
    reliableLrcs.length > 0 && reliableLrcs.every((r) => r.isLive);

  // Collect up to 2 distinct reference durations (e.g., real album LRC duration + iTunes/reported duration)
  // so playbacks for the genuine studio/album arrangement are never filtered out!
  const refDurationBuckets = [];
  const addBucket = (sec) => {
    if (!Number.isFinite(sec) || sec < 60) return;
    if (!refDurationBuckets.some((existing) => Math.abs(existing - sec) <= 18)) {
      refDurationBuckets.push(Math.round(sec));
    }
  };
  if (reliableLrcs[0]?.rec.duration) addBucket(reliableLrcs[0].rec.duration);
  addBucket(itunesDur);
  addBucket(latest.lrcDurationSec);
  if (refDurationBuckets.length === 0) addBucket(latest.playbackDurationSec);

  const playbackLists = await Promise.all(
    refDurationBuckets.slice(0, 2).map((dur) => searchStudioPlaybackCandidates(songTitle, shortArtist, dur)),
  );
  const playbacksById = new Map();
  for (const list of playbackLists) {
    for (const pb of list) {
      const prev = playbacksById.get(pb.videoId);
      if (!prev || (pb.score ?? 0) > (prev.score ?? 0)) {
        playbacksById.set(pb.videoId, pb);
      }
    }
  }
  const playbacks = [...playbacksById.values()];

  const scoredPairs = [];
  for (const pb of playbacks) {
    const pbPenalty = badVideoIds.has(pb.videoId) ? -140 : 0;
    for (const lrc of rankedLrcs.slice(0, 10)) {
      const durDiff = lrc.rec.duration ? Math.abs(pb.seconds - lrc.rec.duration) : null;
      const rawLiveMismatch = Boolean(pb.isLive) !== lrc.isLive;
      const liveMismatch = rawLiveMismatch && !(onlyLiveOfficialRelease && lrc.isLive && !pb.isLive);
      const isExactReportedPair =
        pb.videoId === latest.youtubeVideoId && lrc.rec.id === Number(latest.lrcId);
      let pairScore = (pb.score ?? 0) * 0.85 + pbPenalty + lrc.score;
      if (isExactReportedPair) pairScore -= 60;
      if (durDiff !== null) {
        if (durDiff <= 2) pairScore += 76;
        else if (durDiff <= 4) pairScore += 56;
        else if (durDiff <= 8) pairScore += 38;
        else if (durDiff <= 12) pairScore += 14;
        else if (durDiff > 20) pairScore -= 55;
      }
      if (liveMismatch) pairScore -= 78;
      else if (!pb.isLive && !lrc.isLive) pairScore += 28;
      else if (onlyLiveOfficialRelease && lrc.isLive && !pb.isLive) pairScore += 18;
      if (lrc.quality.isReliable) pairScore += 24;
      else pairScore -= 50;
      if (pb.isOfficial && durDiff !== null && durDiff <= 5 && !liveMismatch) pairScore += 32;

      scoredPairs.push({ pb, lrc, durDiff, liveMismatch, pairScore });
    }
  }
  scoredPairs.sort((a, b) => b.pairScore - a.pairScore);

  const bestPair = scoredPairs[0] ?? null;
  const medianDelay = median(suggestedDelays);

  // Case 1: Pure timing report with user-supplied calibration (and no clearly better replacement playback)
  if (isPureTimingIssue && medianDelay !== null) {
    const usePb =
      bestPair && !badVideoIds.has(bestPair.pb.videoId) && bestPair.pb.videoId === latest.youtubeVideoId
        ? bestPair.pb
        : {
            videoId: latest.youtubeVideoId,
            title: latest.playbackTitle || `${songTitle} (Playback)`,
            author: latest.playbackAuthor || songArtist,
            seconds: latest.playbackDurationSec || bestPair?.pb.seconds || 210,
          };

    if (usePb.videoId) {
      const delaySpread =
        suggestedDelays.length >= 2
          ? Math.max(...suggestedDelays) - Math.min(...suggestedDelays)
          : 999;
      const autoMergeEligible =
        suggestedDelays.length >= 2 && delaySpread <= 1.5 && Math.abs(medianDelay) <= 15;

      return {
        canPropose: true,
        autoMergeEligible,
        autoMergeReason: autoMergeEligible
          ? `Consenso de ${suggestedDelays.length} relatos com atraso consistente (${medianDelay > 0 ? '+' : ''}${medianDelay}s)`
          : 'Atraso sugerido por apenas 1 relato ou com variação — requer revisão rápida no PR',
        strategy: 'delay_calibration',
        songKey,
        songTitle,
        songArtist,
        override: {
          songTitle,
          songArtist,
          youtubeVideoId: usePb.videoId,
          playbackTitle: usePb.title,
          playbackAuthor: usePb.author,
          playbackDurationSec: Math.round(usePb.seconds),
          ...(latest.lrcId ? { preferredLrcId: Number(latest.lrcId) } : bestPair?.lrc ? { preferredLrcId: bestPair.lrc.rec.id } : {}),
          lyricDelaySec: medianDelay,
          verified: true,
          note: `Atraso calibrado automaticamente (${medianDelay > 0 ? '+' : ''}${medianDelay}s) via Issue #${issueNumber}`,
          issueNumber,
          updatedAt: new Date().toISOString(),
        },
        diagnostics: {
          durDiff: bestPair?.durDiff ?? latest.syncDurationDiffSec ?? null,
          alternativesCount: scoredPairs.length,
          reportsCount: reports.length,
        },
      };
    }
  }

  // Case 2: Found a clean, reliable, embeddable replacement (playback, lrc) pair!
  const candidateAlternatives = scoredPairs.filter(
    (p) =>
      !badVideoIds.has(p.pb.videoId) &&
      !badLrcIds.has(p.lrc.rec.id) &&
      p.lrc.quality.isReliable &&
      !p.liveMismatch &&
      (p.durDiff === null || p.durDiff <= 12) &&
      (p.pb.videoId !== latest.youtubeVideoId || p.lrc.rec.id !== Number(latest.lrcId)),
  );

  let bestAlternative = null;
  for (const cand of candidateAlternatives.slice(0, 5)) {
    const embedOk = await checkYouTubeEmbeddable(cand.pb.videoId);
    if (embedOk) {
      bestAlternative = cand;
      break;
    }
  }

  if (bestAlternative) {
    const roundedDiff =
      bestAlternative.durDiff !== null ? Math.round(bestAlternative.durDiff) : null;
    const lrcDur = bestAlternative.lrc.rec.duration ? Math.round(bestAlternative.lrc.rec.duration) : null;
    const isShortOutroExcess =
      lrcDur !== null &&
      bestAlternative.pb.seconds >= lrcDur &&
      bestAlternative.pb.seconds - lrcDur <= 10 &&
      bestAlternative.lrc.quality.lastSec <= bestAlternative.pb.seconds - 5;

    const autoMergeEligible =
      bestAlternative.lrc.quality.isReliable &&
      bestAlternative.lrc.quality.outOfOrderCount === 0 &&
      !bestAlternative.liveMismatch &&
      ((roundedDiff !== null && roundedDiff <= 4) || isShortOutroExcess);

    const mergeReason =
      roundedDiff !== null && roundedDiff <= 4
        ? `Alta confiança: duração compatível (Δ${roundedDiff}s), zero versos fora de ordem e playback embeddable verificado`
        : isShortOutroExcess
          ? `Alta confiança: letra completa sincronizada com playback embeddable (apenas +${bestAlternative.pb.seconds - lrcDur}s de encerramento no final) e zero versos fora de ordem`
          : `Diferença de duração (Δ${roundedDiff ?? '?'}s) — requer revisão rápida no PR`;

    return {
      canPropose: true,
      autoMergeEligible,
      autoMergeReason: mergeReason,
      strategy: 'better_pair',
      songKey,
      songTitle,
      songArtist,
      override: {
        songTitle,
        songArtist,
        youtubeVideoId: bestAlternative.pb.videoId,
        playbackTitle: bestAlternative.pb.title,
        playbackAuthor: bestAlternative.pb.author,
        playbackDurationSec: Math.round(bestAlternative.pb.seconds),
        preferredLrcId: bestAlternative.lrc.rec.id,
        lyricDelaySec: 0,
        verified: true,
        note: `Novo pareamento automático (Δ${roundedDiff ?? '?'}s) via Issue #${issueNumber}`,
        issueNumber,
        updatedAt: new Date().toISOString(),
      },
      diagnostics: {
        durDiff: roundedDiff,
        lrcAlbum: bestAlternative.lrc.rec.albumName || bestAlternative.lrc.rec.trackName,
        lrcDuration: lrcDur,
        alternativesCount: scoredPairs.length,
        reportsCount: reports.length,
      },
    };
  }

  // Case 3: No automatic replacement confident enough — return rich triage report for manual review
  return {
    canPropose: false,
    strategy: 'manual_review',
    songKey,
    songTitle,
    songArtist,
    topCandidates: scoredPairs.slice(0, 3).map((p) => ({
      videoId: p.pb.videoId,
      title: p.pb.title,
      author: p.pb.author,
      seconds: p.pb.seconds,
      lrcId: p.lrc.rec.id,
      lrcDuration: p.lrc.rec.duration ? Math.round(p.lrc.rec.duration) : null,
      durDiff: p.durDiff !== null ? Math.round(p.durDiff) : null,
      outOfOrder: p.lrc.quality.outOfOrderCount,
    })),
    diagnostics: {
      reportsCount: reports.length,
      itunesDur: itunesDur ? Math.round(itunesDur) : null,
    },
  };
}

function buildPrBody(proposal, issueNumber) {
  const ov = proposal.override;
  const strategyLabel =
    proposal.strategy === 'delay_calibration'
      ? `Calibração de atraso da letra (\`${ov.lyricDelaySec > 0 ? '+' : ''}${ov.lyricDelaySec}s\`) baseada no relato do usuário`
      : 'Substituição automática por par Playback + Letra LRCLIB com melhor sincronia';

  return [
    `## 🎵 Ajuste Automático de Sincronia — ${proposal.songTitle} (${proposal.songArtist})`,
    '',
    `Closes #${issueNumber}`,
    '',
    `- **Estratégia aplicada:** ${strategyLabel}`,
    `- **Chave em \`src/data/songSyncOverrides.json\`:** \`${proposal.songKey}\``,
    `- **Playback escolhido:** [${ov.playbackTitle}](https://www.youtube.com/watch?v=${ov.youtubeVideoId}) (${ov.playbackAuthor} • ${formatSec(ov.playbackDurationSec)})`,
    `- **Letra LRCLIB:** \`${ov.preferredLrcId ?? 'padrão'}\`${proposal.diagnostics?.lrcAlbum ? ` (${proposal.diagnostics.lrcAlbum} • ${formatSec(proposal.diagnostics.lrcDuration)})` : ''}`,
    `- **Ajuste de atraso (\`lyricDelaySec\`):** \`${ov.lyricDelaySec ?? 0}s\``,
    `- **Diferença de duração (Δ):** \`${proposal.diagnostics?.durDiff !== null && proposal.diagnostics?.durDiff !== undefined ? `${proposal.diagnostics.durDiff}s` : '—'}\``,
    '',
    '### Como publicar',
    'Confira o link do YouTube acima e clique em **Merge pull request** — a Vercel publica automaticamente em ~1 minuto e a Issue será fechada.',
  ].join('\n');
}

function buildManualTriageComment(proposal) {
  const lines = [
    BOT_MARKER,
    `### 🤖 Triagem Automática — ${proposal.songTitle} (${proposal.songArtist})`,
    '',
    'Analisei este alerta automaticamente, mas **não encontrei uma substituição automática com alta confiança** para abrir um PR seguro (pode ser necessário ajustar o `.lrc` manualmente ou escolher outro vídeo).',
    '',
  ];

  if (proposal.topCandidates?.length > 0) {
    lines.push('**Melhores combinações encontradas na busca automática:**');
    for (const c of proposal.topCandidates) {
      lines.push(
        `- Playback: [${c.title}](https://www.youtube.com/watch?v=${c.videoId}) (${c.author}, ${formatSec(c.seconds)}) + LRCLIB \`#${c.lrcId}\` (${formatSec(c.lrcDuration)}, Δ${c.durDiff ?? '?'}s, fora-de-ordem=${c.outOfOrder})`,
      );
    }
    lines.push('');
  }

  lines.push(
    '👉 Você pode abrir o Antigravity e pedir: *"analisa a issue #' +
      (process.env.ISSUE_NUMBER || '') +
      ' e aplica o ajuste manual em songSyncOverrides.json"*.',
  );
  return lines.join('\n');
}

async function writeGithubOutputs(map) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const lines = [];
  for (const [k, v] of Object.entries(map)) {
    lines.push(`${k}=${String(v ?? '').replace(/\r?\n/g, ' ')}`);
  }
  await fs.appendFile(outFile, `${lines.join('\n')}\n`, 'utf8');
}

async function githubJson(url, token) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'KaraOque-AutoSync-Action/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} on ${url}`);
  }
  return await res.json();
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const sampleIdx = args.indexOf('--sample-json');

  let reports = [];
  let issueNumber = Number(process.env.ISSUE_NUMBER || '0');

  if (sampleIdx !== -1 && args[sampleIdx + 1]) {
    const raw = await fs.readFile(args[sampleIdx + 1], 'utf8');
    const parsed = JSON.parse(raw);
    reports = Array.isArray(parsed) ? parsed : [parsed];
    issueNumber = issueNumber || 999;
  } else {
    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPOSITORY;
    if (!token || !repo || !issueNumber) {
      throw new Error('Missing GITHUB_TOKEN, GITHUB_REPOSITORY, or ISSUE_NUMBER');
    }

    const issue = await githubJson(`https://api.github.com/repos/${repo}/issues/${issueNumber}`, token);
    const comments = await githubJson(
      `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments?per_page=100`,
      token,
    );

    reports.push(...extractReportPayloadsFromText(issue.body));
    for (const c of comments) {
      reports.push(...extractReportPayloadsFromText(c.body));
    }
  }

  if (reports.length === 0) {
    console.log('[auto-sync] No karaoque-sync-report JSON payloads found in this issue. Skipping.');
    await writeGithubOutputs({ changed: 'false', has_comment: 'false' });
    return;
  }

  const proposal = await evaluateAndProposeFix(reports, issueNumber);
  console.log('[auto-sync] Proposal:', JSON.stringify(proposal, null, 2));

  const tmpDir = path.join(ROOT_DIR, '.tmp-auto-sync');
  await fs.mkdir(tmpDir, { recursive: true });
  const prBodyPath = path.join(tmpDir, 'pr-body.md');
  const commentBodyPath = path.join(tmpDir, 'issue-comment.md');

  if (!proposal.canPropose) {
    const commentMd = buildManualTriageComment(proposal);
    await fs.writeFile(commentBodyPath, commentMd, 'utf8');
    await writeGithubOutputs({
      changed: 'false',
      has_comment: 'true',
      comment_body_path: commentBodyPath,
    });
    return;
  }

  if (!dryRun) {
    let current = {};
    try {
      const existingRaw = await fs.readFile(OVERRIDES_PATH, 'utf8');
      current = JSON.parse(existingRaw || '{}');
    } catch {
      current = {};
    }

    const updated = { ...current, [proposal.songKey]: proposal.override };
    const sortedEntries = Object.keys(updated)
      .sort()
      .reduce((acc, k) => {
        acc[k] = updated[k];
        return acc;
      }, {});

    await fs.writeFile(OVERRIDES_PATH, `${JSON.stringify(sortedEntries, null, 2)}\n`, 'utf8');
  }

  const prTitle = `fix(sync): ajusta sincronia de "${proposal.songTitle}" — ${proposal.songArtist} (#${issueNumber})`;
  const prBody = buildPrBody(proposal, issueNumber);
  await fs.writeFile(prBodyPath, prBody, 'utf8');

  const botComment = [
    BOT_MARKER,
    `### 🤖 Ajuste Automático para **${proposal.songTitle}** (${proposal.songArtist})`,
    '',
    `Analisei ${proposal.diagnostics.reportsCount} relato(s) desta música e gerei o novo override verificado em \`src/data/songSyncOverrides.json\`:`,
    '',
    `- **Playback:** [${proposal.override.playbackTitle}](https://www.youtube.com/watch?v=${proposal.override.youtubeVideoId}) (${formatSec(proposal.override.playbackDurationSec)})`,
    `- **Letra LRCLIB:** \`${proposal.override.preferredLrcId ?? 'padrão'}\``,
    `- **Atraso calibrado:** \`${proposal.override.lyricDelaySec ?? 0}s\``,
    `- **Critério de auto-merge:** ${proposal.autoMergeReason}`,
  ].join('\n');
  await fs.writeFile(commentBodyPath, botComment, 'utf8');

  await writeGithubOutputs({
    changed: 'true',
    auto_merge: proposal.autoMergeEligible ? 'true' : 'false',
    has_comment: 'true',
    branch_name: `auto-sync/issue-${issueNumber}`,
    pr_title: prTitle,
    pr_body_path: prBodyPath,
    comment_body_path: commentBodyPath,
    song_key: proposal.songKey,
  });
}

main().catch((err) => {
  console.error('[auto-sync] Fatal error:', err);
  process.exit(1);
});
