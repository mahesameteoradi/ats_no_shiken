export function createAvatarNode(nama: string, fotoUrl?: string | null, sizePx = 34): HTMLElement {
  if (fotoUrl) {
    const img = document.createElement('img');
    img.src = fotoUrl;
    img.alt = `Foto ${nama}`;
    img.className = 'avatar-circle';
    img.style.width = `${sizePx}px`;
    img.style.height = `${sizePx}px`;
    return img;
  }
  const span = document.createElement('span');
  span.className = 'avatar-circle';
  span.style.width = `${sizePx}px`;
  span.style.height = `${sizePx}px`;
  span.textContent = (nama?.trim().charAt(0) || '?').toUpperCase();
  return span;
}

export function formatWita(iso: string | null | undefined): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso)) + ' WITA';
  } catch {
    return iso;
  }
}

export function showAlert(el: HTMLElement | null, message: string, type: 'error' | 'success' | 'warn' = 'error'): void {
  if (!el) return;
  el.textContent = message;
  el.className = `alert alert-${type}`;
  el.classList.remove('hidden');
  showToast(message, type);
}

export function showToast(message: string, type: 'info' | 'success' | 'error' | 'warn' = 'info', durationMs = 4200): void {
  let container = document.getElementById('ats-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'ats-toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const item = document.createElement('div');
  item.className = `toast-item is-${type}`;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Tutup pemberitahuan');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => item.remove());

  item.append(msgSpan, closeBtn);
  container.appendChild(item);

  if (durationMs > 0) {
    setTimeout(() => item.remove(), durationMs);
  }
}

export function uiAlert(opts: { title?: string; message: string; buttonText?: string }): Promise<void> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop ats-ui-modal';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const panel = document.createElement('div');
    panel.className = 'modal-panel';
    panel.style.maxWidth = '430px';

    const title = document.createElement('h2');
    title.className = 'card-title';
    title.style.marginBottom = '0.5rem';
    title.textContent = opts.title ?? 'Pemberitahuan';

    const msg = document.createElement('p');
    msg.style.margin = '0 0 1rem';
    msg.textContent = opts.message;

    const row = document.createElement('div');
    row.className = 'row';
    row.style.justifyContent = 'flex-end';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn btn-primary';
    okBtn.textContent = opts.buttonText ?? 'Mengerti';
    okBtn.addEventListener('click', () => {
      backdrop.remove();
      resolve();
    });

    row.appendChild(okBtn);
    panel.append(title, msg, row);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    okBtn.focus();
  });
}

export function uiConfirm(opts: {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop ats-ui-modal';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const panel = document.createElement('div');
    panel.className = 'modal-panel';
    panel.style.maxWidth = '440px';

    const title = document.createElement('h2');
    title.className = 'card-title';
    title.style.marginBottom = '0.5rem';
    title.textContent = opts.title ?? 'Konfirmasi';

    const msg = document.createElement('p');
    msg.style.margin = '0 0 1rem';
    msg.textContent = opts.message;

    const row = document.createElement('div');
    row.className = 'row-between';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = opts.cancelText ?? 'Batal';
    cancelBtn.addEventListener('click', () => {
      backdrop.remove();
      resolve(false);
    });

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = opts.danger ? 'btn btn-danger' : 'btn btn-primary';
    okBtn.textContent = opts.confirmText ?? 'Ya, Lanjutkan';
    okBtn.addEventListener('click', () => {
      backdrop.remove();
      resolve(true);
    });

    row.append(cancelBtn, okBtn);
    panel.append(title, msg, row);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    okBtn.focus();
  });
}

export function uiPrompt(opts: {
  title: string;
  message?: string;
  placeholder?: string;
  confirmText?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop ats-ui-modal';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const panel = document.createElement('div');
    panel.className = 'modal-panel';
    panel.style.maxWidth = '460px';

    const title = document.createElement('h2');
    title.className = 'card-title';
    title.style.marginBottom = '0.45rem';
    title.textContent = opts.title;

    const form = document.createElement('form');
    form.className = 'form-grid';

    if (opts.message) {
      const msg = document.createElement('p');
      msg.className = 'muted';
      msg.style.margin = '0';
      msg.textContent = opts.message;
      form.appendChild(msg);
    }

    const input = document.createElement('textarea');
    input.className = 'textarea';
    input.rows = 2;
    input.required = true;
    input.placeholder = opts.placeholder ?? 'Tulis alasan...';
    form.appendChild(input);

    const row = document.createElement('div');
    row.className = 'row-between';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-outline';
    cancelBtn.textContent = 'Batal';
    cancelBtn.addEventListener('click', () => {
      backdrop.remove();
      resolve(null);
    });

    const okBtn = document.createElement('button');
    okBtn.type = 'submit';
    okBtn.className = 'btn btn-primary';
    okBtn.textContent = opts.confirmText ?? 'Simpan';

    row.append(cancelBtn, okBtn);
    form.appendChild(row);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      backdrop.remove();
      resolve(val);
    });

    panel.append(title, form);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    input.focus();
  });
}

export function hideAlert(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.add('hidden');
  el.textContent = '';
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(r.map(escapeCsvCell).join(','));
  }
  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
