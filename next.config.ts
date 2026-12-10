import type { NextConfig } from "next";

// cacheComponents desactivado a propósito: es una herramienta interna donde
// todas las páginas dependen del usuario autenticado (cookies) y de datos vivos.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
