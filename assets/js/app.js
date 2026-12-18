(function () {
  var VALID_PREFS = ['system', 'light', 'dark', 'amoled'];
  var THEME_COLORS = {
    light: '#ffffff',
    dark: '#0d1117',
    amoled: '#000000',
  };
  var mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var toggleButton = document.getElementById('mode');
  var menu = document.getElementById('theme-menu');
  var options = menu ? Array.prototype.slice.call(menu.querySelectorAll('[data-theme-value]')) : [];

  function readPref() {
    try {
      var stored = localStorage.getItem('theme');
      if (VALID_PREFS.indexOf(stored) !== -1) {
        return stored;
      }
    } catch (e) {
      // Ignore storage errors in restricted browsing contexts.
    }
    return 'system';
  }

  function writePref(pref) {
    try {
      if (pref === 'system') {
        localStorage.removeItem('theme');
      } else {
        localStorage.setItem('theme', pref);
      }
    } catch (e) {
      // Ignore storage errors in restricted browsing contexts.
    }
  }

  function resolveTheme(pref) {
    if (pref === 'system') {
      return mediaQuery && mediaQuery.matches ? 'dark' : 'light';
    }
    return pref;
  }

  function applyTheme(pref) {
    var resolved = resolveTheme(pref);
    var root = document.documentElement;
    root.setAttribute('data-theme-pref', pref);
    root.setAttribute('data-theme', resolved);

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && THEME_COLORS[resolved]) {
      meta.setAttribute('content', THEME_COLORS[resolved]);
    }

    for (var i = 0; i < options.length; i += 1) {
      var option = options[i];
      var isSelected = option.getAttribute('data-theme-value') === pref;
      option.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    }
  }

  function isMenuOpen() {
    return Boolean(menu && !menu.hidden);
  }

  function setMenuOpen(open, focusTarget) {
    if (!toggleButton || !menu) {
      return;
    }
    menu.hidden = !open;
    toggleButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && focusTarget) {
      focusTarget.focus();
    }
  }

  function activeOption() {
    var pref = readPref();
    for (var i = 0; i < options.length; i += 1) {
      if (options[i].getAttribute('data-theme-value') === pref) {
        return options[i];
      }
    }
    return options[0] || null;
  }

  applyTheme(readPref());

  if (mediaQuery) {
    var handleMediaChange = function () {
      if (readPref() === 'system') {
        applyTheme('system');
      }
    };
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleMediaChange);
    } else if (mediaQuery.addListener) {
      mediaQuery.addListener(handleMediaChange);
    }
  }

  window.addEventListener('storage', function (event) {
    if (event.key === 'theme' || event.key === null) {
      applyTheme(readPref());
    }
  });

  if (toggleButton && menu && options.length > 0) {
    toggleButton.addEventListener('click', function (event) {
      event.stopPropagation();
      var open = !isMenuOpen();
      setMenuOpen(open, open ? activeOption() : null);
    });

    toggleButton.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        var target = event.key === 'ArrowUp' ? options[options.length - 1] : options[0];
        setMenuOpen(true, target);
      }
    });

    menu.addEventListener('keydown', function (event) {
      var index = options.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        toggleButton.focus();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        options[(index + 1) % options.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        options[(index - 1 + options.length) % options.length].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1].focus();
      }
    });

    for (var i = 0; i < options.length; i += 1) {
      options[i].addEventListener('click', function () {
        var nextPref = this.getAttribute('data-theme-value');
        if (VALID_PREFS.indexOf(nextPref) === -1) {
          return;
        }
        writePref(nextPref);
        applyTheme(nextPref);
        setMenuOpen(false);
        toggleButton.focus();
      });
    }

    document.addEventListener('click', function (event) {
      if (isMenuOpen() && !menu.contains(event.target) && !toggleButton.contains(event.target)) {
        setMenuOpen(false);
      }
    });

    document.addEventListener('focusin', function (event) {
      if (isMenuOpen() && !menu.contains(event.target) && !toggleButton.contains(event.target)) {
        setMenuOpen(false);
      }
    });
  }
}());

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
