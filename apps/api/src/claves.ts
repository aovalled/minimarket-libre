import { scryptSync } from 'node:crypto';

// Parámetros scrypt recomendados por OWASP que caben en los 128 MB de un Worker: N=2^14 (16 MB), r=8, p=5.
// Bajarlos deja las contraseñas de todas las tiendas más fáciles de adivinar si alguien copia la base.
export const derivarClave = (clave: string, sal: Uint8Array): Uint8Array => scryptSync(clave.normalize('NFKC'), sal, 32, { N: 16384, r: 8, p: 5 });
