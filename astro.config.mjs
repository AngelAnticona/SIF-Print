// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Todo se renderiza en el servidor Node.js: las páginas dependen de la sesión
  // y la base de datos SQLite solo es accesible desde el servidor.
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [react()],
  security: {
    // La verificación de origen se hace en src/middleware.ts para TODAS las
    // peticiones que modifican datos (formularios y JSON), comparando el
    // encabezado Origin con el Host de la petición.
    checkOrigin: false,
  },
  server: {
  allowedHosts: ['kim-indianapolis-colors-dancing.trycloudflare.com'],
  },  
  vite: {
    plugins: [tailwindcss()],
  },
});
