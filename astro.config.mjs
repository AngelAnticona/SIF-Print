// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Cada comando de Astro (dev, build, check/sync, preview) usa su propia caché de
 * dependencias de Vite en `node_modules/.vite/<comando>`. Si compartieran la
 * misma, ejecutar `astro check` o `astro build` con `astro dev` abierto la
 * regeneraría en modo producción, donde `react/jsx-dev-runtime` exporta
 * `jsxDEV = undefined`, y los formularios de React fallarían en el navegador
 * con «_jsxDEV is not a function».
 * @returns {import('astro').AstroIntegration}
 */
function cachePorComando() {
  return {
    name: 'sif-print:cache-por-comando',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        updateConfig({ vite: { cacheDir: `node_modules/.vite/${command}` } });
      },
    },
  };
}

export default defineConfig({
  // Todo se renderiza en el servidor Node.js: las páginas dependen de la sesión
  // y la base de datos SQLite solo es accesible desde el servidor.
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [react(), cachePorComando()],
  security: {
    // La verificación de origen se hace en src/middleware.ts para TODAS las
    // peticiones que modifican datos (formularios y JSON), comparando el
    // encabezado Origin con el Host de la petición.
    checkOrigin: false,
  },
  server: {
  allowedHosts: ['innovative-whom-ace-font.trycloudflare.com'],
  },  
  vite: {
    plugins: [tailwindcss()],
  },
});
