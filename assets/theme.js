(function () {
  const THEME_KEY = 'theme';

  function readSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch (e) {
      return false;
    }
  }

  function saveTheme(isDark) {
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch (e) {
      // Ignore storage errors (e.g., restricted browsing contexts)
    }
  }

  function getIsDarkMode() {
    return (
      document.documentElement.classList.contains('dark-mode') ||
      (document.body && document.body.classList.contains('dark-mode'))
    );
  }

  function syncToggleButtons(isDark) {
    const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    document.querySelectorAll('#theme-toggle, [data-theme-toggle]').forEach(btn => {
      btn.setAttribute('aria-checked', String(isDark));
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  function applyTheme(isDark, emitEvent) {
    const prev = getIsDarkMode();
    document.documentElement.classList.toggle('dark-mode', isDark);
    if (document.body) {
      document.body.classList.toggle('dark-mode', isDark);
    }
    syncToggleButtons(isDark);
    if (emitEvent && prev !== isDark) {
      window.dispatchEvent(
        new CustomEvent('themechange', {
          detail: { isDark, theme: isDark ? 'dark' : 'light' }
        })
      );
    }
  }

  function initThemeControls() {
    const isDark = readSavedTheme();
    applyTheme(isDark, false);

    document.querySelectorAll('#theme-toggle, [data-theme-toggle]').forEach(btn => {
      if (btn.dataset.themeBound === 'true') return;
      btn.dataset.themeBound = 'true';
      btn.addEventListener('click', () => {
        const nextDark = !getIsDarkMode();
        saveTheme(nextDark);
        applyTheme(nextDark, true);
      });
    });
  }

  // Expose helper for interactive canvases (e.g., p5.js sketches)
  window.getIsDarkMode = getIsDarkMode;

  // Apply saved theme immediately on load to prevent light-mode flash
  applyTheme(readSavedTheme(), false);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeControls);
  } else {
    initThemeControls();
  }

  // Sync theme across open tabs
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) {
      applyTheme(e.newValue === 'dark', true);
    }
  });
})();
