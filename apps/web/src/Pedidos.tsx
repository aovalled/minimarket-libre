import './modulos.css';
import { useRef, useState } from 'react';
import { costoLinea, diaCL } from '#domain';
import { pedir, tienda } from './tienda';
import { Borrar, Espera, Fallo, Q, cant, decimal, fecha, p, useAccion, useDatos } from './ui';

type Item = { id: string; nombre: string; por_kilo: number; stock: number; por_caja: number; costo: number; proveedor_id: string | null; proveedor: string | null; diario: number; pedir: number };
type Datos = { conoce: boolean; abiertos: { id: string; creado_en: number; proveedor_id: string; proveedor: string; productos: number }[]; sugeridos: Item[] };
const texto = (x: Item) => String(x.por_kilo ? x.pedir / 1000 : x.pedir).replace('.', ',');
/** "2 cajas de 12" cuando calza justo; si no, unidades o kilos. */
const enPalabras = (x: Item, n: number) => (!x.por_kilo && x.por_caja > 1 && n % x.por_caja === 0 ? `${n / x.por_caja} ${n === x.por_caja ? 'caja' : 'cajas'} de ${x.por_caja}` : cant(n, !!x.por_kilo));

export function Pedidos() {
  const d = useDatos<Datos>('/pedidos'), [cambios, setCambios] = useState<Record<string, string>>({}), [copiado, setCopiado] = useState(''), ids = useRef<Record<string, string>>({}), a = useAccion();
  if (!d.datos) return <Espera d={d} />;
  const { conoce, abiertos, sugeridos } = d.datos, grupos = [...new Set(sugeridos.map((x) => x.proveedor_id ?? ''))].sort((x, y) => +!x - +!y).map((k) => [k, sugeridos.filter((x) => (x.proveedor_id ?? '') === k)] as const);
  const n = (x: Item) => { const s = cambios[x.id]; return s === undefined ? x.pedir : Math.round(decimal(s) * (x.por_kilo ? 1000 : 1)); };
  const pon = (id: string, s: string) => { setCopiado(''); setCambios((c) => ({ ...c, [id]: s })); };
  const copiar = (k: string, ls: Item[]) => a.hacer(async () => {
    await navigator.clipboard.writeText(`Hola, quisiera pedir:\n${ls.map((x) => `- ${x.nombre}: ${enPalabras(x, n(x))}`).join('\n')}\nGracias. ${tienda().vista.config.nombre}`).catch(() => { throw new Error('Este equipo no dejó copiar. Anota la lista a mano.'); });
    setCopiado(k);
  });
  const pedido = (k: string, ls: Item[]) => a.hacer(async () => {
    // El mismo id si hay que reintentar: el pedido no se anota dos veces.
    await pedir('POST', '/pedidos', { id: (ids.current[k] ??= crypto.randomUUID()), proveedor_id: k, lineas: ls.map((x) => ({ producto_id: x.id, cantidad: n(x) })) });
    delete ids.current[k]; setCambios((c) => Object.fromEntries(Object.entries(c).filter(([id]) => !ls.some((x) => x.id === id)))); await d.cargar();
  });
  return <div className="mod">{!conoce && <p className="aviso">Todavía estoy conociendo el negocio. Con menos de 14 días de ventas, solo sugiero lo que llegó al mínimo que indicaste.</p>}<Fallo de={a.error} />
    {abiertos.length > 0 && <div className="panel"><div className="t"><h2>Pedidos en camino</h2><Q a="Se cierran solos al registrar la factura. Bórralo si no llegó." /></div>{abiertos.map((o) => <div className="f" key={o.id}><span className="x">{o.proveedor}<br /><span className="meta num">{o.productos} {o.productos === 1 ? 'producto' : 'productos'}, pedido el {fecha(diaCL(o.creado_en))}</span></span><Borrar que={`pedido a ${o.proveedor}`} ruta={'pedidos/' + o.id} listo={d.cargar} /></div>)}</div>}
    {grupos.map(([k, todos]) => { const ver = todos.filter((x) => x.pedir > 0 || x.id in cambios), ls = ver.filter((x) => n(x) > 0), otros = todos.filter((x) => !ver.includes(x)), total = ls.reduce((s, x) => s + costoLinea(x.costo, n(x), !!x.por_kilo), 0), sinCosto = ls.some((x) => !x.costo);
      return <div className="panel" key={k || 'sin'}><div className="t"><h2>{k ? todos[0].proveedor : 'Sin proveedor todavía'}</h2><Q a={k ? 'Cambia las cantidades si quieres. Cero lo saca de la lista.' : 'El proveedor se asigna solo cuando registras su primera factura.'} />{ls.length > 0 && <span className="fin num"><b>{p(total)}</b> sin IVA</span>}</div>
        {ver.map((x) => <div className="linea num" key={x.id} style={{ gridTemplateColumns: 'minmax(0,1fr) 104px 110px' }}><span>{x.nombre}<small>Quedan {cant(x.stock, !!x.por_kilo)}{x.diario > 0 && x.stock > 0 ? `, para ${Math.floor(x.stock / x.diario)} días` : ''}{!x.por_kilo && x.por_caja > 1 ? `. Caja de ${x.por_caja}` : ''}</small></span>
          <input className="campo num" inputMode="decimal" aria-label={`Pedir de ${x.nombre}, en ${x.por_kilo ? 'kilos' : 'unidades'}`} value={cambios[x.id] ?? texto(x)} onChange={(e) => pon(x.id, (x.por_kilo ? e.target.value.replace('.', ',').replace(/[^\d,]/g, '') : e.target.value.replace(/\D/g, '')).slice(0, 7))} /><span className="der">{x.costo ? p(costoLinea(x.costo, n(x), !!x.por_kilo)) : <span className="meta">Sin costo</span>}</span></div>)}
        {!ver.length && <p className="meta">Nada urgente que pedir.</p>}{sinCosto && <p className="meta sep">El total no incluye los productos sin costo.</p>}
        <div className="fila sep">{otros.length > 0 && <select className="campo x" aria-label="Agregar un producto a esta lista" value="" onChange={(e) => pon(e.target.value, '')}><option value="">Agregar otro producto</option>{otros.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>}
          {ls.length > 0 && <button className="btn sec" disabled={a.ocupado} onClick={() => copiar(k, ls)}>{copiado === k ? 'Lista copiada' : 'Copiar lista'}</button>}{k && ls.length > 0 && <button className="btn" disabled={a.ocupado} onClick={() => pedido(k, ls)}>Ya lo pedí</button>}</div></div>; })}
    {!sugeridos.length && <div className="panel"><p className="meta">Primero agrega productos o registra una factura.</p></div>}</div>;
}
