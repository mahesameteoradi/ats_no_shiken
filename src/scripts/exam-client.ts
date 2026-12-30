import { callFunction } from './api';

export const BAGIAN_LABELS: Record<string, { id: string; jp: string }> = {
  huruf_kosakata: { id: 'Huruf dan Kosakata', jp: '文字・語彙' },
  percakapan_ungkapan: { id: 'Percakapan dan Ungkapan', jp: '会話・表現' },
  pengetahuan_bahasa: { id: 'Pengetahuan Bahasa', jp: '言語知識' },
  menyimak: { id: 'Menyimak', jp: '聴解' },
  membaca: { id: 'Membaca', jp: '読解' },
};

export interface ExamQuestion {
  nomor: number;
  id: string;
  bagian: string;
  teks_soal: string;
  opsi: Array<{ id: string; teks: string }>;
  gambar_url: string | null;
  audio_url: string | null;
}

export interface ExamAnswerState {
  opsi_id: string | null;
  ragu_ragu: boolean;
  jumlah_putar_audio: number;
}

export interface QueuedSave {
  soal_id: string;
  opsi_id?: string | null;
  ragu_ragu?: boolean;
}

export function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class OfflineSaveQueue {
  private key: string;
  private ujianId: string;
  private flushing = false;
  private onStatusChange: (connected: boolean, pendingCount: number) => void;

  constructor(ujianId: string, onStatusChange: (connected: boolean, pendingCount: number) => void) {
    this.ujianId = ujianId;
    this.key = `ats_queue_${ujianId}`;
    this.onStatusChange = onStatusChange;
  }

  private read(): Record<string, QueuedSave> {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? '{}');
    } catch {
      return {};
    }
  }

  private write(data: Record<string, QueuedSave>): void {
    localStorage.setItem(this.key, JSON.stringify(data));
  }

  enqueue(item: QueuedSave): void {
    const map = this.read();
    map[item.soal_id] = { ...(map[item.soal_id] ?? {}), ...item };
    this.write(map);
    this.flush();
  }

  async flush(): Promise<void> {
    if (this.flushing) return;
    const map = this.read();
    const keys = Object.keys(map);
    if (keys.length === 0) {
      this.onStatusChange(navigator.onLine, 0);
      return;
    }

    if (!navigator.onLine) {
      this.onStatusChange(false, keys.length);
      return;
    }

    this.flushing = true;
    try {
      for (const k of keys) {
        const item = map[k];
        const res = await callFunction<{ code?: string }>('ujian-simpan', {
          ujian_id: this.ujianId,
          soal_id: item.soal_id,
          opsi_id: item.opsi_id,
          ragu_ragu: item.ragu_ragu,
        });

        if (res.ok) {
          const latest = this.read();
          delete latest[k];
          this.write(latest);
        } else if (res.data.code === 'TIME_UP' || res.status === 409) {
          this.clear();
          window.location.href = `/siswa/hasil?id=${encodeURIComponent(this.ujianId)}`;
          return;
        } else if (res.status === 423) {
          this.clear();
          window.location.href = '/siswa';
          return;
        } else {
          this.onStatusChange(false, Object.keys(this.read()).length);
          return;
        }
      }
      this.onStatusChange(true, Object.keys(this.read()).length);
    } catch {
      this.onStatusChange(false, Object.keys(this.read()).length);
    } finally {
      this.flushing = false;
    }
  }

  clear(): void {
    localStorage.removeItem(this.key);
  }
}
