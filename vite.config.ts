import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    // Mantém os subsets de fonte como arquivos próprios: com a CSP estrita
    // (`font-src 'self'`), fontes embutidas como data: seriam bloqueadas.
    assetsInlineLimit: (filePath) => (/\.(?:woff2?|ttf|otf)$/iu.test(filePath) ? false : undefined),
  },
});
