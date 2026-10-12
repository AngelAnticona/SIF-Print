/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Usuario autenticado en la petición actual, o null si no hay sesión válida. */
    usuario: import('./lib/tipos').UsuarioSesion | null;
  }
}
