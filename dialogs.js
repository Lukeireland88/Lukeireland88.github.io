let siteDialogRoot = null;
let siteDialogResolve = null;
let siteDialogLastFocus = null;

function ensureSiteDialog() {
  if (siteDialogRoot) return siteDialogRoot;

  const root = document.createElement('div');
  root.className = 'site-dialog';
  root.hidden = true;

  const backdrop = document.createElement('div');
  backdrop.className = 'site-dialog__backdrop';

  const panel = document.createElement('div');
  panel.className = 'site-dialog__panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'siteDialogTitle');
  panel.setAttribute('aria-describedby', 'siteDialogMessage');

  const title = document.createElement('h2');
  title.className = 'site-dialog__title';
  title.id = 'siteDialogTitle';

  const message = document.createElement('p');
  message.className = 'site-dialog__message';
  message.id = 'siteDialogMessage';

  const actions = document.createElement('div');
  actions.className = 'site-dialog__actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-queue-action btn-queue-action--clear';
  cancelBtn.id = 'siteDialogCancel';

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn btn-queue-action btn-queue-action--send';
  confirmBtn.id = 'siteDialogConfirm';

  actions.appendChild(cancelBtn);
  actions.appendChild(confirmBtn);
  panel.appendChild(title);
  panel.appendChild(message);
  panel.appendChild(actions);
  root.appendChild(backdrop);
  root.appendChild(panel);
  document.body.appendChild(root);

  function finish(result) {
    if (!siteDialogResolve) return;
    const resolve = siteDialogResolve;
    siteDialogResolve = null;
    root.hidden = true;
    const previous = siteDialogLastFocus;
    siteDialogLastFocus = null;
    if (previous && typeof previous.focus === 'function') {
      previous.focus();
    }
    resolve(result);
  }

  backdrop.addEventListener('click', () => finish(false));
  cancelBtn.addEventListener('click', () => finish(false));
  confirmBtn.addEventListener('click', () => finish(true));

  root.addEventListener('keydown', (event) => {
    if (root.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
      return;
    }
    if (event.key !== 'Tab') return;

    const buttons = [cancelBtn, confirmBtn].filter((button) => !button.hidden);
    if (buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  siteDialogRoot = root;
  return root;
}

function showSiteDialog(options) {
  const settings = options || {};
  const root = ensureSiteDialog();
  const title = root.querySelector('#siteDialogTitle');
  const message = root.querySelector('#siteDialogMessage');
  const cancelBtn = root.querySelector('#siteDialogCancel');
  const confirmBtn = root.querySelector('#siteDialogConfirm');
  const hasCancel = !!settings.cancelText;

  title.textContent = settings.title || 'Notice';
  message.textContent = settings.message || '';
  confirmBtn.textContent = settings.confirmText || 'OK';
  confirmBtn.classList.toggle('btn-queue-action--danger', !!settings.danger);
  confirmBtn.classList.toggle('btn-queue-action--send', !settings.danger);

  if (hasCancel) {
    cancelBtn.hidden = false;
    cancelBtn.textContent = settings.cancelText;
  } else {
    cancelBtn.hidden = true;
  }

  if (siteDialogResolve) {
    const previous = siteDialogResolve;
    siteDialogResolve = null;
    previous(false);
  }

  return new Promise((resolve) => {
    siteDialogResolve = resolve;
    siteDialogLastFocus = document.activeElement;
    root.hidden = false;
    const focusTarget = settings.danger && hasCancel ? cancelBtn : confirmBtn;
    window.setTimeout(() => focusTarget.focus(), 0);
  });
}
