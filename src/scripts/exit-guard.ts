import { callFunction, getSupabaseConfig, loadSession } from './api';

export interface ExitGuardOptions {
  ujianId: string;
  aturanAktif: boolean;
  isFinishing: () => boolean;
  isOwnPopupOpen: () => boolean;
  onShowBackPopup: (onConfirmExit: () => void, onCancel: () => void) => void;
  onLocked: (penyebab: string) => void;
}

export function attachExitGuard(opts: ExitGuardOptions): () => void {
  let triggered = false;
  let internalPopupActive = false;

  async function reportExit(penyebab: string, useKeepalive = false) {
    if (opts.isFinishing() || triggered) return;
    if (opts.aturanAktif) triggered = true;

    if (useKeepalive) {
      const { url, anonKey } = getSupabaseConfig();
      const session = loadSession();
      if (url && anonKey && session?.access_token) {
        fetch(`${url}/functions/v1/ujian-keluar`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: anonKey,
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ ujian_id: opts.ujianId, penyebab }),
        }).catch(() => {});
      }
      return;
    }

    const res = await callFunction<{ locked: boolean }>('ujian-keluar', {
      ujian_id: opts.ujianId,
      penyebab,
    });
    if (res.ok && res.data.locked) {
      opts.onLocked(penyebab);
    } else {
      triggered = false;
    }
  }

  // 1. Tutup / muat ulang: dialog bawaan browser
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (opts.isFinishing()) return;
    e.preventDefault();
    e.returnValue = '';
  };

  const onPageHide = () => {
    if (opts.isFinishing()) return;
    reportExit('tutup_atau_muat_ulang', true);
  };

  // 2. Tombol Kembali browser: pop-up peringatan (Batal = lanjut, Keluar = kunci)
  history.pushState({ atsExam: true }, '');
  const onPopState = () => {
    if (opts.isFinishing()) return;
    history.pushState({ atsExam: true }, '');
    internalPopupActive = true;
    opts.onShowBackPopup(
      () => {
        internalPopupActive = false;
        reportExit('kembali_browser');
      },
      () => {
        internalPopupActive = false;
      },
    );
  };

  // 3. Pindah tab / aplikasi
  const onVisibilityChange = () => {
    if (document.hidden && !opts.isFinishing() && !internalPopupActive && !opts.isOwnPopupOpen()) {
      reportExit('pindah_tab');
    }
  };

  // 4. Kehilangan fokus jendela di laptop (pointer: fine)
  const isDesktopPointer = window.matchMedia('(pointer: fine)').matches;
  const onWindowBlur = () => {
    if (!isDesktopPointer) return;
    if (!opts.isFinishing() && !internalPopupActive && !opts.isOwnPopupOpen()) {
      reportExit('hilang_fokus');
    }
  };

  // 5. Keluar layar penuh
  let wasFullscreen = Boolean(document.fullscreenElement);
  const onFullscreenChange = () => {
    const isFs = Boolean(document.fullscreenElement);
    if (wasFullscreen && !isFs && !opts.isFinishing() && !internalPopupActive && !opts.isOwnPopupOpen()) {
      reportExit('keluar_fullscreen');
    }
    wasFullscreen = isFs;
  };

  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('popstate', onPopState);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('fullscreenchange', onFullscreenChange);

  return () => {
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('popstate', onPopState);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
  };
}
