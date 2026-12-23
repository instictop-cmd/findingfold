/* Apply the saved colour theme before the stylesheet paints. */
(() => {
  const KEY = 'findingfold-theme';
  const options = ['system', 'light', 'dark'];
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const valid = value => options.includes(value);
  function preference() {
    try {
      const saved = localStorage.getItem(KEY);
      if (valid(saved)) return saved;
    } catch { /* storage may be blocked */ }
    return 'system';
  }
  function resolved(mode) {
    return mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
  }
  function apply(mode = preference()) {
    const value = resolved(mode);
    root.dataset.theme = value;
    root.dataset.themePreference = mode;
    root.style.colorScheme = value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value === 'dark' ? '#13111a' : '#faf9f4');
    return { preference: mode, resolved: value };
  }
  function set(mode) {
    if (!valid(mode)) return apply();
    try { localStorage.setItem(KEY, mode); } catch { /* storage may be blocked */ }
    return apply(mode);
  }
  function onChange(callback) {
    media.addEventListener('change', () => {
      if (preference() === 'system') callback(apply());
    });
  }
  apply();
  window.FindingfoldTheme = { key: KEY, options, preference, apply, set, onChange };
})();
