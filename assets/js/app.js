(() => {
  const theme = window.lsTheme;
  const toggleButton = document.getElementById('mode');
  const menu = document.getElementById('theme-menu');
  const options = menu ? Array.from(menu.querySelectorAll('[data-theme-value]')) : [];
  const LABELS = {
    system: 'System',
    light: 'Light',
    dark: 'Dark',
  };
  const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function syncUI() {
    if (!theme) return;
    const pref = theme.get();
    if (toggleButton) {
      const label = `Color theme: ${LABELS[pref] || 'System'}`;
      toggleButton.setAttribute('aria-label', label);
      toggleButton.setAttribute('title', label);
    }
    options.forEach((option) => {
      const active = option.getAttribute('data-theme-value') === pref;
      option.setAttribute('aria-pressed', active ? 'true' : 'false');
      option.classList.toggle('is-active', active);
    });
  }

  function setMenuOpen(open) {
    if (!toggleButton || !menu) return;
    menu.hidden = !open;
    toggleButton.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  syncUI();

  if (mediaQuery && mediaQuery.addEventListener && theme) {
    mediaQuery.addEventListener('change', () => {
      if (theme.get() === 'system') {
        theme.sync();
        syncUI();
      }
    });
  }

  if (theme) {
    window.addEventListener('storage', (event) => {
      if (event.key === 'theme' || event.key === null) {
        theme.reload();
        syncUI();
      }
    });
  }

  if (toggleButton && menu && options.length > 0 && theme) {
    toggleButton.addEventListener('click', (event) => {
      event.stopPropagation();
      setMenuOpen(menu.hidden);
    });

    menu.addEventListener('click', (event) => {
      const option = event.target.closest('[data-theme-value]');
      if (!option) return;
      theme.set(option.getAttribute('data-theme-value'));
      syncUI();
      setMenuOpen(false);
      toggleButton.focus();
    });

    const closeOnOutside = (event) => {
      if (!menu.hidden && !menu.contains(event.target) && !toggleButton.contains(event.target)) {
        setMenuOpen(false);
      }
    };

    document.addEventListener('click', closeOnOutside);
    document.addEventListener('focusin', closeOnOutside);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        setMenuOpen(false);
        toggleButton.focus();
      }
    });
  }
})();

/* eslint-disable */
var clipboard = new ClipboardJS('.btn-clipboard');

clipboard.on('success', function(e) {
    /*
    console.info('Action:', e.action);
    console.info('Text:', e.text);
    console.info('Trigger:', e.trigger);
    */

    e.clearSelection();
});

clipboard.on('error', function(e) {
    console.error('Action:', e.action);
    console.error('Trigger:', e.trigger);
});
/* eslint-enable */
