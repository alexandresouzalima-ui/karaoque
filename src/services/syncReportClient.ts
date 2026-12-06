import { SyncReportPayload } from '../types/karaoke';

const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

export interface SyncReportResponse {
  ok: boolean;
  mode?: 'github_issue' | 'github_comment' | 'local_file';
  issueNumber?: number;
  issueUrl?: string;
  message?: string;
  code?: string;
  error?: string;
}

export async function sendSyncReport(
  payload: SyncReportPayload,
): Promise<SyncReportResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/sync-report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error: 'O servidor de alertas não respondeu no formato esperado. Tente novamente.',
      };
    }

    const data = (await res.json()) as SyncReportResponse;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        code: data.code,
        error: data.error || 'Não foi possível enviar o alerta agora.',
      };
    }

    return data;
  } catch {
    return {
      ok: false,
      error: 'Sem conexão com o servidor para enviar o alerta. Verifique sua internet.',
    };
  }
}
