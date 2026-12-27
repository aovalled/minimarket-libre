import { useEffect, useState, type ReactNode } from 'react';
import { NOMBRE_ROL, puede } from '#domain';
import { Acceso } from './Acceso';
import { Bienvenida } from './Bienvenida';
import { recordarCelular } from './codigo';
import { Compras } from './Compras';
import { Celular } from './Escaner';
import { Inicio } from './Inicio';
import { Mas } from './Mas';
import { CambiarPersona } from './Persona';
import { Plata } from './Plata';
import { Productos } from './Productos';
import { Stock } from './Stock';
import { Turno } from './Turno';
import { Vender } from './Vender';
import { pedir, useTienda } from './tienda';
import { Marca } from './ui';

/** En el celular la barra muestra cinco; estas pasan a Más. */
const A_MAS = ['compras', 'stock', 'plata'];

const I = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const MENU = [
  { ir: 'inicio', n: 'Inicio', p: 'vender', i: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />, v: Inicio },
  { ir: 'vender', n: 'Vender', p: 'vender', i: <><path d="M3 5h2l2.4 10h10l2.1-7H6.2" /><circle cx="9" cy="19" r="1.4" /><circle cx="16" cy="19" r="1.4" /></>, v: Vender },
  { ir: 'compras', n: 'Compras', p: 'ver_compras', i: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />, v: Compras },
  { ir: 'productos', n: 'Productos', p: 'ver_costos', i: <path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" />, v: Productos },
  { ir: 'stock', n: 'Stock', p: 'vender', i: <path d="M4 3v18M20 3v18M4 11h16M4 19h16M7 11V6h5v5M12 19v-5h5v5" />, v: Stock },
  { ir: 'turno', n: 'Turno', p: 'vender', i: <><rect x="3" y="7" width="18" height="11" rx="2" /><circle cx="12" cy="12.5" r="2.4" /></>, v: Turno },
  { ir: 'plata', n: 'Mi plata', p: 'ver_plata', i: <><path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7l11-3v3" /><circle cx="16" cy="13.5" r="1.3" /></>, v: Plata },
  { ir: 'mas', n: 'Más', p: null, i: <><circle cx="5.5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="18.5" cy="12" r="1.4" /></>, v: Mas },
] as const;

export function App() {
  const { cargando, yo, vista, falla } = useTienda(), [hash, setHash] = useState(location.hash), [leida, setLeida] = useState(false), nombre = vista.config.nombre;
  useEffect(() => { const f = () => { setHash(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { document.title = nombre; }, [nombre]);
  useEffect(() => { if (yo?.id) void recordarCelular(); }, [yo?.id]);
  if (hash.startsWith('#escaner=')) return <Celular codigo={hash.slice(9)} />;
  if (hash.startsWith('#clave=')) return <Acceso token={hash.slice(7)} />;
  if (falla) return <main className="entrar"><form><div className="l"><Marca /></div><div className="c"><h1>No se puede guardar</h1><p className="aviso" role="alert">{falla}</p></div></form></main>;
  if (cargando) return null;
  if (!yo) return <Acceso />;
  const menu = MENU.filter((m) => !m.p || puede(yo.rol, m.p)), [ir, sub] = hash.slice(1).split('/'), a = menu.find((m) => m.ir === ir) ?? menu[0];
  return <div className="app" key={yo.id}>
    <nav className="lat" aria-label="Principal"><div className="logo"><Marca /></div>
      {menu.map((m) => <button key={m.ir} className={menu.length > 5 && A_MAS.includes(m.ir) ? 'pc' : undefined} aria-current={m === a ? 'page' : undefined} onClick={() => (location.hash = m.ir)}><I>{m.i}</I>{m.n}</button>)}
      <CambiarPersona clase="quien">{yo.nombre}<br />{vista.turno ? `Turno ${vista.turno.numero}` : puede(yo.rol, 'vender') ? 'Sin turno' : NOMBRE_ROL[yo.rol]}<span>Cambiar</span></CambiarPersona></nav>
    <main>{puede(yo.rol, 'vender') && !vista.categorias.length ? <p className="meta" role="status">Preparando la tienda…</p> : <a.v key={a.ir} sub={sub} />}</main>
    {!!yo.bienvenida && !leida && <Bienvenida boton="Empezar a usar mi tienda" cerrar={() => { setLeida(true); pedir('POST', '/bienvenida').catch(() => {}); }} />}
  </div>;
}
