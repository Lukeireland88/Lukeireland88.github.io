(function () {
  const THEME_KEY = 'karaokeTheme';

  function systemTheme() {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function readSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {
      /* private mode */
    }
    return null;
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function updateToggle() {
    const light = currentTheme() === 'light';
    const status = document.getElementById('themeStatus');
    if (status) status.textContent = light ? 'Day mode is on.' : 'Night mode is on.';
    const btn = document.getElementById('themeToggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', light ? 'true' : 'false');
    btn.setAttribute('aria-label', light ? 'Switch to night mode' : 'Switch to day mode');
    const icon = btn.querySelector('i');
    if (icon) icon.className = light ? 'fas fa-moon' : 'fas fa-sun';
  }

  function applyTheme(theme, persist) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.style.colorScheme = next;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'light' ? '#f3effc' : '#07061a');
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch (_) {
        /* private mode */
      }
    }
    updateToggle();
  }

  applyTheme(readSavedTheme() || systemTheme(), false);

  document.addEventListener('DOMContentLoaded', function () {
    updateToggle();
    const btn = document.getElementById('themeToggle');
    if (btn) {
      btn.addEventListener('click', function () {
        applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true);
      });
    }

    const media = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = function () {
      if (!readSavedTheme()) applyTheme(systemTheme(), false);
    };
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
    } else if (typeof media.addListener === 'function') {
      media.addListener(onChange);
    }
  });
})();
