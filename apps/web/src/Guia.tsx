import { useEffect, type ReactNode } from 'react';
import './guia.css';
import { pedir, useTienda } from './tienda';
import { Espera, Fallo, Q, useAccion, useDatos } from './ui';

type Id = 'datos' | 'productos' | 'turno' | 'venta' | 'cierre';
type Datos = { activa: boolean; pasos: { id: Id; hecho: boolean }[] };
const PASOS: Record<Id, { n: string; d: string; ir: string; b: string; i: string; otro?: { ir: string; b: string } }> = {
  datos: { n: 'Revisa tus datos', d: 'Pon a qué hora termina cada turno y cuánto quieres ganar en cada categoría. Después toca Guardar.', ir: 'mas/ajustes', b: 'Ir a Ajustes', i: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' },
  productos: { n: 'Carga tus productos', d: 'Ingresa la última factura y los productos se crean solos. También puedes escanearlos uno por uno. Parte por lo que más vendes.', ir: 'compras', b: 'Ingresar una factura', otro: { ir: 'productos', b: 'Escanear productos' }, i: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8' },
  turno: { n: 'Abre el turno', d: 'Cuenta los billetes y monedas del cajón. Así, al cerrar, se sabe si cuadra.', ir: 'turno', b: 'Abrir el turno', i: 'M5 7h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM12 15a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z' },
  venta: { n: 'Haz una venta', d: 'Escanea o toca los productos, aprieta Cobrar y elige cómo te pagan.', ir: 'vender', b: 'Ir a Vender', i: 'M3 5h2l2.4 10h10l2.1-7H6.2M9 20.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8zM16 20.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z' },
  cierre: { n: 'Cierra el turno', d: 'Al terminar, cuenta la plata. La pantalla te dice cuánto debería haber y cuánto guardar.', ir: 'turno', b: 'Cerrar el turno', i: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2' },
};
const Paso = ({ id, n, hecho, children }: { id: Id; n: number; hecho?: boolean; children?: ReactNode }) => {
  const x = PASOS[id], ir = (h: string) => () => { location.hash = h; };
  return <div className="paso"><svg viewBox="0 0 24 24" aria-hidden="true" className={n % 2 ? undefined : 'sol'}><path d={x.i} /></svg><div className="x"><b>{n}. {x.n} {hecho && <span className="pil">Listo</span>}</b><p>{x.d}</p></div>
    <div className="fila"><button className="btn" onClick={ir(x.ir)}>{x.b}</button>{x.otro && <button className="btn sec" onClick={ir(x.otro.ir)}>{x.otro.b}</button>}{children}</div></div>;
};

/** Tarjeta de Inicio: muestra solo el paso que toca. Si no carga, no estorba. */
export function TarjetaGuia() {
  const d = useDatos<Datos>('/guia'), a = useAccion(), { cola } = useTienda(), { cargar } = d, x = d.datos;
  useEffect(() => { if (!cola.length) void cargar(); }, [cola.length, cargar]);
  if (!x?.activa) return null;
  const hechos = x.pasos.filter((y) => y.hecho).length, i = x.pasos.findIndex((y) => !y.hecho), total = x.pasos.length;
  const pon = (cuerpo: { accion: string; paso?: Id }) => a.hacer(async () => { await pedir('PUT', '/guia', cuerpo); await cargar(); });
  return <section className="panel guia" aria-label="Guía para empezar"><div className="t"><h2>{i < 0 ? 'Listo, ya sabes lo principal' : 'Para empezar'}</h2><Q a="Los primeros pasos. Se marcan solos cuando los haces." /><span className="meta num" role="status">{hechos} de {total}</span>
    {i >= 0 && <span className="fin"><button className="link" disabled={a.ocupado} onClick={() => pon({ accion: 'cerrar' })}>Saltar guía</button></span>}</div>
    <div className="avan" aria-hidden="true">{x.pasos.map((y, k) => <i key={y.id} className={y.hecho ? 'ya' : k === i ? 'si' : undefined} />)}</div>
    {i < 0 ? <div className="fila"><p className="x">Desde ahora la tienda se ordena contigo. Si quieres repasar, la guía está en Más.</p><button className="btn" disabled={a.ocupado} onClick={() => pon({ accion: 'cerrar' })}>Terminar</button></div>
      : <Paso id={x.pasos[i].id} n={i + 1}><button className="link" disabled={a.ocupado} onClick={() => pon({ accion: 'marcar', paso: x.pasos[i].id })}>Ya lo hice</button></Paso>}
    <Fallo de={a.error} /></section>;
}

/** En Más: qué hace cada paso, y volver a recorrerla. */
export function Guia() {
  const d = useDatos<Datos>('/guia'), a = useAccion();
  if (!d.datos) return <Espera d={d} />;
  return <div className="panel"><div className="t"><h2>Los primeros pasos</h2><Q a="Qué se hace en cada paso y dónde está." /><button className="btn sec fin" disabled={a.ocupado} onClick={() => a.hacer(async () => { await pedir('PUT', '/guia', { accion: 'repetir' }); location.hash = 'inicio'; })}>Repetir la guía</button></div><Fallo de={a.error} />
    {d.datos.pasos.map((y, k) => <Paso key={y.id} id={y.id} n={k + 1} hecho={d.datos!.activa && y.hecho} />)}</div>;
}
