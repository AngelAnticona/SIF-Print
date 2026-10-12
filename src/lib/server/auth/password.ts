import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Hash de contraseñas con scrypt (incluido en Node.js, sin dependencias nativas
// adicionales). Parámetros según la recomendación de OWASP: N=2^17, r=8, p=1.
const N = 2 ** 17;
const R = 8;
const P = 1;
const LONGITUD_CLAVE = 64;
const BYTES_SAL = 16;

function derivar(password: string, sal: Buffer, n: number, r: number, p: number, longitud: number): Promise<Buffer> {
  return new Promise((resolver, rechazar) => {
    scrypt(password, sal, longitud, { N: n, r, p, maxmem: 256 * n * r }, (error, clave) =>
      error ? rechazar(error) : resolver(clave),
    );
  });
}

/** Genera el hash a guardar: `scrypt$N$r$p$sal$hash` (sal y hash en base64). */
export async function crearHashPassword(password: string): Promise<string> {
  const sal = randomBytes(BYTES_SAL);
  const clave = await derivar(password, sal, N, R, P, LONGITUD_CLAVE);
  return ['scrypt', N, R, P, sal.toString('base64'), clave.toString('base64')].join('$');
}

/** Compara una contraseña con un hash guardado, en tiempo constante. */
export async function verificarPassword(password: string, hashGuardado: string): Promise<boolean> {
  const [algoritmo, n, r, p, sal, clave] = hashGuardado.split('$');
  if (algoritmo !== 'scrypt' || !n || !r || !p || !sal || !clave) return false;
  const esperada = Buffer.from(clave, 'base64');
  try {
    const obtenida = await derivar(password, Buffer.from(sal, 'base64'), Number(n), Number(r), Number(p), esperada.length);
    return timingSafeEqual(obtenida, esperada);
  } catch {
    return false;
  }
}
