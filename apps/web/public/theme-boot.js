// Applies the saved theme before first paint (see src/app/appearance.ts).
// A file rather than an inline script, so the Content-Security-Policy can forbid inline scripts.
try {
  var a = localStorage.getItem('daybook:appearance');
  var dark = a === 'dark' || (a !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
} catch (e) {}
