import { useState } from 'react';
import { MEDIOS, NOMBRE_DOCUMENTO, NOMBRE_MEDIO, diaCL, mesDe, type Documento, type Medio } from '#domain';
import { Mes, nombreMes } from './Plata';
import { Campo, Espera, Q, cant, fecha, p, useDatos } from './ui';
import './plata.css';

type Dia = { dia: string; n: number; total: number };
type Datos = { dias: Dia[]; medios: { medio: Medio; monto: number }[]; productos: { id: string | null; nombre: string; por_kilo: number; cantidad: number; total: number; neto: number; costo: number; sin_costo: number }[]; categorias: { nombre: string; total: number; gana: number }[]; horas: { hora: number; total: number; n: number }[]; resumen: { n: number; total: number; neto: number; iva: number; descuento: number; anuladas: number; costo: number } };
type Barra = { k: string; n: number; total: number };

/** Un rango largo se junta por mes: con más de 31 filas la lista ya no se lee. Los días sin venta también se muestran. */
export function porDia(dias: Dia[], desde: string, hasta: string): Barra[] {
  const m = new Map(dias.map((d) => [d.dia, d])), a = Date.parse(desde), largo = (Date.parse(hasta) - a) / 864e5 + 1;
  if (largo > 31) { const r = new Map<string, Barra>(); for (const d of dias) { const k = nombreMes(mesDe(d.dia)), x = r.get(k) ?? { k, n: 0, total: 0 }; r.set(k, { k, n: x.n + d.n, total: x.total + d.total }); } return [...r.values()]; }
  const f = new Intl.DateTimeFormat('es-CL', { weekday: 'short', timeZone: 'UTC' });
  return Array.from({ length: largo }, (_, i) => { const t = a + i * 864e5, dia = new Date(t).toISOString().slice(0, 10), x = m.get(dia); return { k: `${f.format(t)} ${fecha(dia).slice(0, 5)}`, n: x?.n ?? 0, total: x?.total ?? 0 }; });
}
function Barras({ titulo, ayuda, primera, filas }: { titulo: string; ayuda: string; primera: string; filas: Barra[] }) {
  const max = Math.max(...filas.map((f) => f.total));
  return <div className="panel"><div className="t"><h2>{titulo}</h2><Q a={ayuda} /></div><table className="barras"><caption className="oculto">{titulo}</caption><thead><tr><th>{primera}</th><th><span className="oculto">Comparación</span></th><th className="der">Vendido</th></tr></thead><tbody>{filas.map((f) => <tr key={f.k} title={f.n ? `${f.n} ${f.n === 1 ? 'venta' : 'ventas'}` : undefined}><td>{f.k}</td><td aria-hidden="true">{f.total > 0 && <i style={{ width: (f.total / max) * 100 + '%' }} />}</td><td className="der">{f.total ? p(f.total) : '–'}</td></tr>)}</tbody></table></div>;
}

const CSV = [['ventas', 'Ventas'], ['compras', 'Compras'], ['gastos', 'Gastos'], ['iva', 'Compras sin factura']] as const;
type SinIva = { compras: { id: string; fecha: string; proveedor: string; tipo: Documento; total: number; iva_perdido: number }[]; productos: { id: string; nombre: string; por_kilo: number; stock: number; documento: Documento; costo: number; iva: number; iva_stock: number }[]; sin_decir: number };
/** Cuánto IVA no se recupera por comprar con boleta o sin nada. Son dos miradas de la misma plata, por eso no se suman. */
function SinFactura() {
  const [mes, setMes] = useState(mesDe(diaCL())), [todos, setTodos] = useState(false), d = useDatos<SinIva>('/reportes/iva?mes=' + mes), x = d.datos;
  if (!x) return <div className="sep"><Espera d={d} /></div>;
  const suma = x.compras.reduce((s, k) => s + k.iva_perdido, 0), stock = x.productos.reduce((s, y) => s + y.iva_stock, 0);
  return <div className="panel sep"><div className="t"><h2>IVA que pierdes por comprar sin factura</h2><Q a="Estimación: lo que recuperarías si hubieras pagado lo mismo con factura." /><Mes valor={mes} cambia={setMes} /></div>
    <div className="kpis pl sep dosk"><div className="g"><span className="e">Compras del mes<Q a="Solo cuenta las compras registradas en Compras con boleta o sin documento." /></span><b className={suma ? 'neg' : ''}>{p(suma)}</b><small>{x.compras.length} {x.compras.length === 1 ? 'compra' : 'compras'} sin factura</small></div>
      <div className="g"><span className="e">En lo que queda hoy<Q a="El IVA dentro de la mercadería que queda y se compró sin factura." /></span><b className={stock ? 'neg' : ''}>{p(stock)}</b><small>{x.productos.length} {x.productos.length === 1 ? 'producto' : 'productos'} sin factura</small></div></div>
    {x.sin_decir > 0 && <p className="aviso sep">Falta decir con qué se {x.sin_decir === 1 ? 'compró 1 producto' : `compraron ${x.sin_decir} productos`}, así que el total puede ser mayor. <a className="link" href="#productos">Ir a Productos</a></p>}
    {x.compras.length > 0 && <div className="tw sep"><table><thead><tr><th>Compra</th><th className="der">Pagaste</th><th className="der">IVA perdido</th></tr></thead><tbody>{x.compras.map((k) => <tr key={k.id}><td><a className="link" href={'#compras/' + k.id}>{k.proveedor}</a><small>{fecha(k.fecha)}, {NOMBRE_DOCUMENTO[k.tipo].toLowerCase()}</small></td><td className="der">{p(k.total)}</td><td className="der neg">{p(k.iva_perdido)}</td></tr>)}</tbody></table></div>}
    {x.productos.length > 0 && <div className="tw sep"><table><thead><tr><th>Producto</th><th className="der">Te cuesta</th><th className="der">IVA perdido</th><th className="der">En lo que queda</th></tr></thead><tbody>{x.productos.slice(0, todos ? undefined : 20).map((y) => <tr key={y.id}><td><a className="link" href={'#productos/' + y.id}>{y.nombre}</a><small>{NOMBRE_DOCUMENTO[y.documento]}</small></td><td className="der">{p(y.costo)}{y.por_kilo ? ' /kg' : ''}</td><td className="der neg">{p(y.iva)}{y.por_kilo ? ' /kg' : ''}</td><td className="der">{p(y.iva_stock)}<small>{cant(y.stock, !!y.por_kilo)}</small></td></tr>)}</tbody></table></div>}
    {x.productos.length > 20 && !todos && <button className="link" onClick={() => setTodos(true)}>Ver los {x.productos.length} productos</button>}</div>;
}
export function Reportes() {
  const hoy = diaCL(), [r, setR] = useState({ desde: hoy, hasta: hoy, otro: false }), [mes, setMes] = useState(mesDe(hoy)), [todos, setTodos] = useState(false), d = useDatos<Datos>(`/reportes?desde=${r.desde}&hasta=${r.hasta}`), x = d.datos;
  const rangos = [['Hoy', hoy], ['7 días', diaCL(Date.now() - 6 * 864e5)], ['Este mes', mesDe(hoy) + '-01']] as const, elegido = r.otro ? '' : rangos.find(([, a]) => a === r.desde)?.[0];
  const horas = x?.horas.filter((h, i, l) => l.slice(0, i + 1).some((y) => y.n) && l.slice(i).some((y) => y.n)) ?? [], sin = x?.productos.reduce((s, y) => s + y.sin_costo, 0) ?? 0;
  return <><div className="tabs">{rangos.map(([n, a]) => <button key={n} aria-pressed={n === elegido} onClick={() => setR({ desde: a, hasta: hoy, otro: false })}>{n}</button>)}<button aria-pressed={r.otro} onClick={() => setR({ ...r, otro: true })}>Otras fechas</button></div>
    {r.otro && <div className="panel"><div className="campos"><Campo de="Desde"><input className="campo" type="date" value={r.desde} max={r.hasta} onChange={(e) => e.target.value && e.target.value <= r.hasta && setR({ ...r, desde: e.target.value })} /></Campo><Campo de="Hasta"><input className="campo" type="date" value={r.hasta} min={r.desde} max={hoy} onChange={(e) => e.target.value >= r.desde && e.target.value <= hoy && setR({ ...r, hasta: e.target.value })} /></Campo></div></div>}
    {!x || d.error ? <Espera d={d} /> : !x.resumen.n ? <div className="panel sep"><p className="meta">No hay ventas en esas fechas.</p></div> : <>
      <div className="kpis pl sep"><div className="osc g"><span className="e">Vendido<Q a="Todo lo que pagaron los clientes, con IVA y sin ventas anuladas." /></span><b>{p(x.resumen.total)}</b><small>{x.resumen.n} {x.resumen.n === 1 ? 'venta' : 'ventas'}{x.resumen.anuladas > 0 && `, ${x.resumen.anuladas} anuladas`}</small></div>
        <div className="lim g"><span className="e">Ganancia<Q a="Ventas sin IVA menos lo que costaron. No descuenta gastos." /></span><b>{p(x.resumen.neto - x.resumen.costo)}</b><small>{sin ? `Falta el costo en ${sin} de lo vendido` : 'Antes de gastos'}</small></div>
        <div><span className="e">Venta promedio<Q a="Cuánto gasta en promedio cada cliente." /></span><b>{p(x.resumen.total / x.resumen.n)}</b><small>por cliente</small></div>
        <div><span className="e">IVA<Q a="La parte de tus ventas que corresponde al IVA." /></span><b>{p(x.resumen.iva)}</b><small>{x.resumen.descuento ? `${p(x.resumen.descuento)} en descuentos` : 'Sin descuentos'}</small></div></div>
      <div className="dos">{r.desde !== r.hasta && <Barras titulo="Ventas por día" ayuda="Cuánto se vendió cada día. Un rango largo se junta por mes." primera="Día" filas={porDia(x.dias, r.desde, r.hasta)} />}
        <Barras titulo="Ventas por hora" ayuda="A qué hora se vende más. Sirve para reponer antes." primera="Hora" filas={horas.map((h) => ({ k: `${h.hora}:00`, n: h.n, total: h.total }))} />
        <Barras titulo="Por categoría" ayuda="Qué tipo de productos vende más." primera="Categoría" filas={x.categorias.map((k) => ({ k: k.nombre, n: 0, total: k.total }))} />
        <div className="panel"><div className="t"><h2>Formas de pago</h2><Q a="Cuánto entró por cada forma de pago." /></div>{MEDIOS.map((m) => <div className="f b" key={m}><span className="x">{NOMBRE_MEDIO[m]}</span><b className="num">{p(x.medios.find((y) => y.medio === m)?.monto ?? 0)}</b></div>)}</div></div>
      <div className="panel sep"><div className="t"><h2>Productos vendidos</h2><Q a="Ordenados por venta. La ganancia es sin IVA." /></div><div className="tw"><table><thead><tr><th>Producto</th><th className="der">Cantidad</th><th className="der">Vendido</th><th className="der">Ganancia</th></tr></thead><tbody>{x.productos.slice(0, todos ? undefined : 20).map((y) => <tr key={y.id ?? y.nombre}><td>{y.nombre}</td><td className="der">{cant(y.cantidad, !!y.por_kilo)}</td><td className="der"><b>{p(y.total)}</b></td><td className={'der' + (!y.sin_costo && y.neto < y.costo ? ' neg' : '')}>{y.sin_costo ? <span className="meta">Falta el costo</span> : p(y.neto - y.costo)}</td></tr>)}</tbody></table></div>{x.productos.length > 20 && !todos && <button className="link" onClick={() => setTodos(true)}>Ver los {x.productos.length} productos</button>}</div></>}
    <SinFactura />
    <div className="panel sep"><div className="t"><h2>Descargar para Excel</h2><Q a="Un archivo por mes, listo para abrir en Excel o mandar al contador." /></div><div className="fila"><Mes valor={mes} cambia={setMes} />{CSV.map(([t, n]) => <a key={t} className="btn sec dl" href={`/api/v1/reportes/csv?tipo=${t}&mes=${mes}`} download>{n}</a>)}</div></div></>;
}
