import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_GITHUB_REPO = 'alexandresouzalima-ui/karaoque';
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_PER_IP = 12;
const ipHits = new Map();

const ISSUE_TYPE_META = {
  lyrics_early: {
    label: 'Letra adiantada (aparece antes da voz)',
    ghLabel: 'letra-adiantada',
    color: 'f59e0b',
  },
  lyrics_late: {
    label: 'Letra atrasada (aparece depois da voz)',
    ghLabel: 'letra-atrasada',
    color: 'fb923c',
  },
  lyrics_out_of_order: {
    label: 'Letra fora de ordem / versos trocados',
    ghLabel: 'fora-de-ordem',
    color: 'ef4444',
  },
  wrong_lyrics: {
    label: 'Letra de outra música / versão errada',
    ghLabel: 'letra-errada',
    color: 'e11d48',
  },
  wrong_playback: {
    label: 'Playback / áudio errado ou com intro longa',
    ghLabel: 'playback-errado',
    color: '8b5cf6',
  },
};

function sanitizeStr(val, maxLen = 200) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeNum(val, min = -1000, max = 100000) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
}

function normalizeSongKey(title, artist) {
  const clean = (s) =>
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\(.*?\)/g, ' ')
      .replace(/\b(e|and|feat|ft)\b/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const shortArtist = (String(artist ?? '').split('&')[0] ?? artist).split(',')[0] ?? '';
  return `${clean(title)}::${clean(shortArtist)}`;
}

function formatSec(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  const abs = Math.max(0, Math.round(sec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${m}:${String(s).padStart(2, '0')} (${sec}s)`;
}

function escapeMd(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function checkRateLimit(clientIp) {
  const ip = sanitizeStr(clientIp || 'unknown', 64);
  const now = Date.now();
  const timestamps = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= RATE_LIMIT_MAX_PER_IP) {
    return false;
  }
  timestamps.push(now);
  ipHits.set(ip, timestamps);
  return true;
}

export function validateSyncReportPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Payload inválido.' };
  }

  const songTitle = sanitizeStr(raw.songTitle, 160);
  const songArtist = sanitizeStr(raw.songArtist, 160);
  const issueType = sanitizeStr(raw.issueType, 40);

  if (!songTitle || !songArtist) {
    return { error: 'Título e artista da música são obrigatórios.' };
  }
  if (!ISSUE_TYPE_META[issueType]) {
    return { error: 'Tipo de problema de sincronia inválido.' };
  }

  const songKey = normalizeSongKey(songTitle, songArtist);
  const youtubeVideoId = sanitizeStr(raw.youtubeVideoId, 32) || null;
  const cleanVideoId =
    youtubeVideoId && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeVideoId) ? youtubeVideoId : null;

  return {
    data: {
      songId: sanitizeStr(raw.songId, 120) || songKey,
      songKey,
      songTitle,
      songArtist,
      songGenre: sanitizeStr(raw.songGenre, 80) || 'Desconhecido',
      songSource: sanitizeStr(raw.songSource, 32) || 'online',
      issueType,
      issueLabel: ISSUE_TYPE_META[issueType].label,
      issueGhLabel: ISSUE_TYPE_META[issueType].ghLabel,
      comment: sanitizeStr(raw.comment, 400),
      reporterName: sanitizeStr(raw.reporterName, 60),
      suggestedDelaySec: sanitizeNum(raw.suggestedDelaySec, -360, 360),
      reportedAtPlaybackSec: sanitizeNum(raw.reportedAtPlaybackSec, 0, 3600),
      youtubeVideoId: cleanVideoId,
      playbackTitle: sanitizeStr(raw.playbackTitle, 200) || null,
      playbackAuthor: sanitizeStr(raw.playbackAuthor, 120) || null,
      playbackDurationSec: sanitizeNum(raw.playbackDurationSec, 0, 3600),
      lrcId: sanitizeNum(raw.lrcId, 1, 999999999),
      lrcAlbumName: sanitizeStr(raw.lrcAlbumName, 160) || null,
      lrcDurationSec: sanitizeNum(raw.lrcDurationSec, 0, 3600),
      firstLyricSec: sanitizeNum(raw.firstLyricSec, 0, 3600),
      lyricsCount: sanitizeNum(raw.lyricsCount, 0, 5000),
      syncConfidence: sanitizeStr(raw.syncConfidence, 24) || null,
      syncDurationDiffSec: sanitizeNum(raw.syncDurationDiffSec, 0, 3600),
      reportedAtIso: new Date().toISOString(),
    },
  };
}

function buildReportSummaryTable(data) {
  const ytLink = data.youtubeVideoId
    ? `[${escapeMd(data.playbackTitle || data.youtubeVideoId)}](https://www.youtube.com/watch?v=${data.youtubeVideoId})`
    : '—';
  const delayText =
    data.suggestedDelaySec !== null
      ? `${data.suggestedDelaySec > 0 ? '+' : ''}${data.suggestedDelaySec}s`
      : 'Não ajustado';

  const rows = [
    ['Música', `**${escapeMd(data.songTitle)}** — ${escapeMd(data.songArtist)}`],
    ['ID / Chave', `\`${escapeMd(data.songId)}\` / \`${escapeMd(data.songKey)}\``],
    ['Gênero / Origem', `${escapeMd(data.songGenre)} (${escapeMd(data.songSource)})`],
    ['Problema relatado', `**${escapeMd(data.issueLabel)}**`],
    ['Playback YouTube', ytLink],
    ['Canal / Duração Playback', `${escapeMd(data.playbackAuthor || '—')} • ${formatSec(data.playbackDurationSec)}`],
    ['Letra LRCLIB', data.lrcId ? `ID \`${data.lrcId}\` (${escapeMd(data.lrcAlbumName || '—')}) • ${formatSec(data.lrcDurationSec)}` : 'Sem letra LRCLIB vinculada'],
    ['1ª Voz / Versos', `${formatSec(data.firstLyricSec)} • ${data.lyricsCount ?? '—'} versos`],
    ['Confiança / Dif. Duração', `\`${escapeMd(data.syncConfidence || '—')}\` • Δ ${data.syncDurationDiffSec !== null ? `${data.syncDurationDiffSec}s` : '—'}`],
    ['Momento do alerta', formatSec(data.reportedAtPlaybackSec)],
    ['Ajuste sugerido pelo usuário', `\`${delayText}\``],
    ['Quem reportou', escapeMd(data.reporterName || 'Usuário anônimo')],
  ];

  let md = '| Campo | Detalhe |\n| --- | --- |\n';
  for (const [k, v] of rows) {
    md += `| ${k} | ${v} |\n`;
  }
  if (data.comment) {
    md += `\n**Comentário do usuário:**\n> ${data.comment.replace(/\n/g, '\n> ')}\n`;
  }
  return md;
}

function buildNewIssueBody(data) {
  const overrideObj = {
    [data.songKey]: {
      youtubeVideoId: data.youtubeVideoId || 'YOUTUBE_ID_VERIFICADO',
      preferredLrcId: data.lrcId || undefined,
      lyricDelaySec: data.suggestedDelaySec ?? 0,
      verified: true,
      note: 'Ajustado a partir de relato de usuário',
    },
  };

  return [
    `## 🚨 Alerta de Sincronia — ${data.songTitle} (${data.songArtist})`,
    '',
    buildReportSummaryTable(data),
    '',
    '### Como aplicar o ajuste definitivo',
    '- [ ] A GitHub Action automática (`Auto Sync Triage`) analisará este alerta e abrirá um PR em `src/data/songSyncOverrides.json`',
    '- [ ] Revisar e aprovar o PR (ou ajustar manualmente em `src/data/songSyncOverrides.json`)',
    '- [ ] Ao fazer merge na `main`, a Vercel publica automaticamente e esta Issue fecha',
    '',
    '<details>',
    '<summary>Template pronto para <code>src/data/songSyncOverrides.json</code></summary>',
    '',
    '```json',
    JSON.stringify(overrideObj, null, 2),
    '```',
    '</details>',
    '',
    '<details>',
    '<summary>Payload JSON técnico (leitura automática)</summary>',
    '',
    '<!-- karaoque-sync-report -->',
    '```json',
    JSON.stringify(data, null, 2),
    '```',
    '</details>',
  ].join('\n');
}

function buildFollowUpCommentBody(data) {
  return [
    `### 🔁 Novo relato de sincronia para esta música (${data.reportedAtIso})`,
    '',
    buildReportSummaryTable(data),
    '',
    '<details>',
    '<summary>Payload JSON técnico</summary>',
    '',
    '```json',
    JSON.stringify(data, null, 2),
    '```',
    '</details>',
  ].join('\n');
}

async function githubFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'KaraOque-SyncReport/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });
  return res;
}

async function ensureLabel(owner, repo, token, name, color, description) {
  try {
    await githubFetch(`https://api.github.com/repos/${owner}/${repo}/labels`, token, {
      method: 'POST',
      body: JSON.stringify({ name, color, description }),
    });
  } catch {
    // Label may already exist or token may not have label-create permission; non-fatal
  }
}

async function findExistingOpenIssue(owner, repo, token, songKey, expectedTitle) {
  try {
    const res = await githubFetch(
      `https://api.github.com/repos/${owner}/${repo}/issues?state=open&labels=sync-report&per_page=100`,
      token,
    );
    if (!res.ok) return null;
    const issues = await res.json();
    if (!Array.isArray(issues)) return null;

    const normExpected = expectedTitle.toLowerCase();
    for (const issue of issues) {
      if (issue.pull_request) continue;
      const titleMatch = String(issue.title ?? '').toLowerCase() === normExpected;
      const keyMatch = String(issue.body ?? '').includes(`"songKey": "${songKey}"`);
      if (titleMatch || keyMatch) {
        return issue;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function submitSyncReport(rawPayload, { clientIp = 'unknown' } = {}) {
  if (!checkRateLimit(clientIp)) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Muitos alertas enviados recentemente. Aguarde alguns minutos e tente novamente.',
      },
    };
  }

  const validated = validateSyncReportPayload(rawPayload);
  if (validated.error || !validated.data) {
    return {
      status: 400,
      body: { ok: false, code: 'INVALID_PAYLOAD', error: validated.error },
    };
  }

  const data = validated.data;
  const token = (process.env.GITHUB_TOKEN || process.env.KARAOQUE_GITHUB_TOKEN || '').trim();
  const repoFull = (process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  const [owner, repo] = repoFull.split('/');

  // Local dev fallback when GITHUB_TOKEN isn't configured yet
  if (!token || !owner || !repo) {
    if (process.env.VERCEL !== '1') {
      try {
        const localLogPath = path.join(process.cwd(), '.sync-reports.local.jsonl');
        await fs.appendFile(localLogPath, `${JSON.stringify(data)}\n`, 'utf8');
        return {
          status: 201,
          body: {
            ok: true,
            mode: 'local_file',
            message:
              'Alerta salvo localmente em .sync-reports.local.jsonl (configure GITHUB_TOKEN para enviar automaticamente ao GitHub).',
          },
        };
      } catch {
        // fall through to not configured error
      }
    }

    return {
      status: 503,
      body: {
        ok: false,
        code: 'GITHUB_NOT_CONFIGURED',
        error:
          'O repositório de alertas ainda precisa da variável GITHUB_TOKEN configurada no servidor.',
      },
    };
  }

  const issueTitle = `[Sincronia] ${data.songTitle} — ${data.songArtist}`;
  const typeMeta = ISSUE_TYPE_META[data.issueType];

  // Ensure base & category labels exist (non-fatal if already present)
  await Promise.all([
    ensureLabel(
      owner,
      repo,
      token,
      'sync-report',
      'f97316',
      'Alerta de usuário sobre sincronia ou ordem de letra',
    ),
    ensureLabel(owner, repo, token, typeMeta.ghLabel, typeMeta.color, typeMeta.label),
  ]);

  // Deduplicate: append a comment if an open sync-report Issue already exists for this song!
  const existing = await findExistingOpenIssue(owner, repo, token, data.songKey, issueTitle);
  if (existing && existing.number) {
    const commentRes = await githubFetch(
      `https://api.github.com/repos/${owner}/${repo}/issues/${existing.number}/comments`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ body: buildFollowUpCommentBody(data) }),
      },
    );

    if (!commentRes.ok) {
      const errText = await commentRes.text().catch(() => '');
      console.error('[sync-report] GitHub comment failed:', commentRes.status, errText);
      return {
        status: 502,
        body: {
          ok: false,
          code: 'GITHUB_API_ERROR',
          error: 'Não foi possível registrar o alerta no GitHub agora. Tente novamente.',
        },
      };
    }

    // Add issue-type label if not already on the issue
    await githubFetch(
      `https://api.github.com/repos/${owner}/${repo}/issues/${existing.number}/labels`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ labels: [typeMeta.ghLabel] }),
      },
    ).catch(() => {});

    return {
      status: 200,
      body: {
        ok: true,
        mode: 'github_comment',
        issueNumber: existing.number,
        issueUrl: existing.html_url,
        message: `Alerta adicionado à solicitação #${existing.number} desta música!`,
      },
    };
  }

  // Create a brand new GitHub Issue for this song
  const createRes = await githubFetch(
    `https://api.github.com/repos/${owner}/${repo}/issues`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        title: issueTitle,
        body: buildNewIssueBody(data),
        labels: ['sync-report', typeMeta.ghLabel],
      }),
    },
  );

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    console.error('[sync-report] GitHub create issue failed:', createRes.status, errText);
    return {
      status: 502,
      body: {
        ok: false,
        code: 'GITHUB_API_ERROR',
        error: 'Não foi possível enviar o alerta ao repositório agora. Tente novamente em instantes.',
      },
    };
  }

  const created = await createRes.json();
  return {
    status: 201,
    body: {
      ok: true,
      mode: 'github_issue',
      issueNumber: created.number,
      issueUrl: created.html_url,
      message: `Alerta enviado com sucesso (#${created.number})! Nossa equipe vai corrigir essa música.`,
    },
  };
}
