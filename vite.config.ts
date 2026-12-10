import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import fs from "fs";
import { transform } from "esbuild";

// De 3D-tafel (public/wegi/spel/index.html) wordt bij het bouwen onleesbaar gemaakt (minify),
// net als de rest van de site. De spelregels staan sowieso alleen op de server.
function wegiMinify() {
  return {
    name: "wegi-3d-minify",
    apply: "build" as const,
    async closeBundle() {
      const f = path.resolve(__dirname, "dist/wegi/spel/index.html");
      if (!fs.existsSync(f)) return;
      let html = fs.readFileSync(f, "utf8");
      const js = /<script type="module">([\s\S]*?)<\/script>/;
      const m = html.match(js);
      if (!m) throw new Error("wegi-3d-minify: script niet gevonden");
      const out = await transform(m[1], { minify: true, format: "esm", loader: "js", legalComments: "none", target: "es2020" });
      html = html.replace(js, () => `<script type="module">${out.code}</script>`);
      const css = /<style>([\s\S]*?)<\/style>/;
      const c = html.match(css);
      if (c) { const o = await transform(c[1], { minify: true, loader: "css" }); html = html.replace(css, () => `<style>${o.code}</style>`); }
      html = html.replace(/<!--[\s\S]*?-->/g, "");
      fs.writeFileSync(f, html);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    wegiMinify(),
    mode === 'development' &&
    componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
