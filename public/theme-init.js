(function () {
  try {
    var stored = localStorage.getItem("sentinelx-theme");
    var theme = stored === "light" || stored === "dark" ? stored : "system";
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var dark = theme === "dark" || (theme === "system" && prefersDark);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch (_error) {
    // Sem acesso ao localStorage: segue o tema claro padrão.
  }
})();
