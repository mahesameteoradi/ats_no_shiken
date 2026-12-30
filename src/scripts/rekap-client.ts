import { callFunction } from './api';
import { createAvatarNode, downloadCsv, formatWita, hideAlert, showAlert } from './ui-utils';

interface UjianOpt { id: string; judul: string; jenis: string; level: string | null; }
interface SiswaOpt { id: string; login_id: string; nama: string; }

interface RekapPerUjianRow {
  status: string;
  cara_berakhir: string | null;
  selesai_pada: string | null;
  skor_total: number | null;
  skor_bagian: Record<string, number> | null;
  lulus: boolean | null;
  pengguna: { login_id: string; nama: string; foto_url?: string | null } | null;
}

interface RekapPerSiswaRow {
  status: string;
  cara_berakhir: string | null;
  selesai_pada: string | null;
  skor_total: number | null;
  skor_bagian: Record<string, number> | null;
  lulus: boolean | null;
  cbt_ujian: { judul: string; jenis: string; level: string | null; nilai_lulus: number } | null;
}

export function initRekapPage() {
  let activeJenis: 'JFT' | 'JLPT' = 'JFT';
  let activeMode: 'per_ujian' | 'per_siswa' = 'per_ujian';
  let lastCsvData: { filename: string; headers: string[]; rows: Array<Array<unknown>> } | null = null;

  const alertEl = document.getElementById('rekap-alert');
  const tabJft = document.getElementById('tab-jft')!;
  const tabJlpt = document.getElementById('tab-jlpt')!;
  const modeUjian = document.getElementById('mode-ujian')!;
  const modeSiswa = document.getElementById('mode-siswa')!;
  const selectTarget = document.getElementById('select-target') as HTMLSelectElement;
  const thead = document.getElementById('rekap-thead')!;
  const tbody = document.getElementById('rekap-tbody')!;
  const btnCsv = document.getElementById('btn-csv') as HTMLButtonElement;

  let ujianOpts: UjianOpt[] = [];
  let siswaOpts: SiswaOpt[] = [];

  async function loadFilters() {
    lastCsvData = null;
    btnCsv.disabled = true;
    const res = await callFunction<{ ujian: UjianOpt[]; siswa: SiswaOpt[] }>('rekap-nilai', {
      action: 'filters',
      jenis: activeJenis,
    });
    if (!res.ok) {
      showAlert(alertEl, res.data.error ?? 'Gagal memuat filter rekap.');
      return;
    }
    ujianOpts = res.data.ujian ?? [];
    siswaOpts = res.data.siswa ?? [];
    renderTargetSelect();
  }

  function renderTargetSelect() {
    selectTarget.innerHTML = '';
    if (activeMode === 'per_ujian') {
      const def = document.createElement('option');
      def.value = '';
      def.textContent = `-- Pilih Ujian ${activeJenis} --`;
      selectTarget.appendChild(def);
      for (const u of ujianOpts) {
        const opt = document.createElement('option');
        opt.value = u.id;
        opt.textContent = u.level ? `${u.judul} (${u.level})` : u.judul;
        selectTarget.appendChild(opt);
      }
    } else {
      const def = document.createElement('option');
      def.value = '';
      def.textContent = `-- Pilih Siswa (${activeJenis}) --`;
      selectTarget.appendChild(def);
      for (const s of siswaOpts) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = `${s.nama} (${s.login_id})`;
        selectTarget.appendChild(opt);
      }
    }
    tbody.innerHTML = '<tr><td colspan="6" class="muted">Pilih data untuk menampilkan rekap.</td></tr>';
  }

  async function loadTable() {
    hideAlert(alertEl);
    lastCsvData = null;
    btnCsv.disabled = true;
    const targetId = selectTarget.value;
    if (!targetId) return;

    if (activeMode === 'per_ujian') {
      const res = await callFunction<{ ujian: UjianOpt; rows: RekapPerUjianRow[] }>('rekap-nilai', {
        action: 'per_ujian',
        jenis: activeJenis,
        ujian_id: targetId,
      });
      if (!res.ok) {
        showAlert(alertEl, res.data.error ?? 'Gagal memuat rekap ujian.');
        return;
      }

      const headers = ['ID Siswa', 'Nama', 'Status', 'Skor Total', 'Lulus', 'Cara Berakhir', 'Selesai (WITA)', 'Rincian Bagian'];
      thead.innerHTML = `<tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>`;
      tbody.innerHTML = '';

      const rows = res.data.rows ?? [];
      if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="muted">Belum ada peserta.</td></tr>';
        return;
      }

      const csvRows: Array<Array<unknown>> = [];
      for (const r of rows) {
        const bagStr = r.skor_bagian
          ? Object.entries(r.skor_bagian).map(([k, v]) => `${k}: ${v}`).join('; ')
          : '-';
        const lulusStr = r.lulus === null ? '-' : r.lulus ? 'Lulus' : 'Tidak Lulus';
        const selesaiStr = formatWita(r.selesai_pada);
        const vals = [
          r.pengguna?.login_id ?? '-',
          r.pengguna?.nama ?? '-',
          r.status,
          r.skor_total ?? '-',
          lulusStr,
          r.cara_berakhir ?? '-',
          selesaiStr,
          bagStr,
        ];
        csvRows.push(vals);
        const tr = document.createElement('tr');
        vals.forEach((v, idx) => {
          const td = document.createElement('td');
          if (idx === 1) {
            const w = document.createElement('div');
            w.className = 'row';
            w.append(createAvatarNode(r.pengguna?.nama ?? '-', r.pengguna?.foto_url, 28));
            const sp = document.createElement('span');
            sp.textContent = String(v);
            w.appendChild(sp);
            td.appendChild(w);
          } else {
            td.textContent = String(v);
          }
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      }

      lastCsvData = {
        filename: `rekap-${activeJenis}-${res.data.ujian.judul.replace(/[^a-zA-Z0-9_-]+/g, '_')}.csv`,
        headers,
        rows: csvRows,
      };
      btnCsv.disabled = false;
    } else {
      const res = await callFunction<{ rows: RekapPerSiswaRow[] }>('rekap-nilai', {
        action: 'per_siswa',
        jenis: activeJenis,
        siswa_id: targetId,
      });
      if (!res.ok) {
        showAlert(alertEl, res.data.error ?? 'Gagal memuat rekap siswa.');
        return;
      }

      const headers = ['Judul Ujian', 'Jenis/Level', 'Status', 'Skor Total', 'Lulus', 'Cara Berakhir', 'Selesai (WITA)'];
      thead.innerHTML = `<tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>`;
      tbody.innerHTML = '';

      const rows = res.data.rows ?? [];
      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="muted">Belum ada riwayat ujian ${activeJenis} untuk siswa ini.</td></tr>`;
        return;
      }

      const csvRows: Array<Array<unknown>> = [];
      for (const r of rows) {
        const u = r.cbt_ujian;
        const vals = [
          u?.judul ?? '-',
          u ? (u.level ? `${u.jenis} ${u.level}` : u.jenis) : activeJenis,
          r.status,
          r.skor_total ?? '-',
          r.lulus === null ? '-' : r.lulus ? 'Lulus' : 'Tidak Lulus',
          r.cara_berakhir ?? '-',
          formatWita(r.selesai_pada),
        ];
        csvRows.push(vals);
        const tr = document.createElement('tr');
        for (const v of vals) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }

      lastCsvData = {
        filename: `rekap-siswa-${activeJenis}.csv`,
        headers,
        rows: csvRows,
      };
      btnCsv.disabled = false;
    }
  }

  tabJft.addEventListener('click', () => {
    activeJenis = 'JFT';
    tabJft.setAttribute('aria-selected', 'true');
    tabJlpt.setAttribute('aria-selected', 'false');
    loadFilters();
  });

  tabJlpt.addEventListener('click', () => {
    activeJenis = 'JLPT';
    tabJft.setAttribute('aria-selected', 'false');
    tabJlpt.setAttribute('aria-selected', 'true');
    loadFilters();
  });

  modeUjian.addEventListener('click', () => {
    activeMode = 'per_ujian';
    modeUjian.setAttribute('aria-selected', 'true');
    modeSiswa.setAttribute('aria-selected', 'false');
    renderTargetSelect();
  });

  modeSiswa.addEventListener('click', () => {
    activeMode = 'per_siswa';
    modeUjian.setAttribute('aria-selected', 'false');
    modeSiswa.setAttribute('aria-selected', 'true');
    renderTargetSelect();
  });

  selectTarget.addEventListener('change', loadTable);
  btnCsv.addEventListener('click', () => {
    if (lastCsvData) {
      downloadCsv(lastCsvData.filename, lastCsvData.headers, lastCsvData.rows);
    }
  });

  loadFilters();
}
