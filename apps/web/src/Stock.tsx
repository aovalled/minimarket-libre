import './modulos.css';
import { useState } from 'react';
import { normCodigo, puede } from '#domain';
import type { Producto } from './aplicar';
import { useCodigo } from './codigo';
import { BotonEscanear } from './Escaner';
import { URGENCIA, estadoDe, valorDe, type Estado } from './existencias';
import { useTienda } from './tienda';
import { Cabecera, Dibujo, Q, calza, cant, p, useDatos } from './ui';

const PIL: Record<Estado, [string, string]> = { revisar: ['r', 'Revisar'], sin: ['r', 'Sin stock'], poco: ['w', 'Queda poco'], bien: ['', 'Bien'] };
const FILTROS = { todos: 'Todos', poco: 'Queda poco', sin: 'Sin stock' };
type Filtro = keyof typeof FILTROS;

export function Stock() {
  const { yo, vista, red } = useTienda(), { categorias } = vista, edita = puede(yo!.rol, 'editar_productos'), costos = puede(yo!.rol, 'ver_costos');
  const [filtro, setFiltro] = useState<Filtro>('todos'), [cat, setCat] = useState(''), [busca, setBusca] = useState('');
  // La tienda guardada en el equipo no trae costos a propósito: se piden aparte, y de nuevo al volver internet.
  const d = useDatos<{ productos: Producto[] }>(costos && red ? '/productos' : null), costo = new Map(d.datos?.productos.map((x) => [x.id, x.costo_prom]));
  const todos = vista.productos.filter((x) => x.activo).map((x) => ({ x, e: estadoDe(x), v: valorDe(x, costo.get(x.id)) })).sort((a, b) => URGENCIA[a.e] - URGENCIA[b.e] || a.x.nombre.localeCompare(b.x.nombre, 'es'));
  const hay = todos.filter((t) => t.x.stock > 0), conCosto = hay.filter((t) => t.v != null), sinCosto = hay.length - conCosto.length, poco = todos.filter((t) => t.e === 'poco').length, sinDatos = red && !d.error ? 'Cargando…' : 'No disponible ahora';
  const exacto = todos.find((t) => t.x.codigos.includes(normCodigo(busca)));
  const lista = todos.filter((t) => (filtro === 'todos' || (filtro === 'poco' ? t.e === 'poco' : t.x.stock <= 0)) && (!cat || t.x.categoria_id === cat) && (exacto ? t === exacto : calza(`${t.x.nombre} ${t.x.codigos.join(' ')}`, busca)));
  const ver = (b: string) => { setFiltro('todos'); setCat(''); setBusca(b); };
  useCodigo(ver);
  return <><Cabecera titulo="Stock" ayuda="Lo que hay en la tienda. Baja con cada venta y sube con cada compra."><BotonEscanear />{edita && <button className="btn" onClick={() => (location.hash = 'mas/inventario')}>Contar</button>}</Cabecera>
    <div className="kpis"><div className="osc g"><span className="e">Con stock<Q a="Productos distintos que tienen al menos algo en la tienda." /></span><b>{hay.length}</b><small>de {todos.length} {todos.length === 1 ? 'producto' : 'productos'}</small></div>
      {costos && <div className="lim g"><span className="e">Vale a costo<Q a="Lo que te costó la mercadería que hay, sin IVA." /></span><b>{!d.datos ? '–' : hay.length && !conCosto.length ? 'Sin costo' : p(conCosto.reduce((s, t) => s + t.v!, 0))}</b><small>{!d.datos ? sinDatos : sinCosto ? `Falta el costo de ${sinCosto}` : 'Sin IVA'}</small></div>}
      <div><span className="e">Queda poco<Q a="Llegaron a la cantidad en que pediste avisar." /></span><b>{poco}</b><small>Para reponer pronto</small></div>
      <div><span className="e">Sin stock<Q a="No queda ninguno, o se vendió más de lo ingresado." /></span><b>{todos.length - hay.length}</b><small>Para comprar o revisar</small></div></div>
    <div className="panel"><div className="tabs" role="group" aria-label="Filtrar por estado">{(Object.keys(FILTROS) as Filtro[]).map((k) => <button key={k} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{FILTROS[k]}</button>)}</div>
      <div className="busca2"><input className="busca elige" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && /^\d{6,}$/.test(busca.trim())) { ver(busca.trim()); e.currentTarget.select(); } }} placeholder="Busca por nombre o código" aria-label="Buscar en stock" />
        <select className="busca elige" aria-label="Categoría" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Todas las categorías</option>{categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></div>
      {lista.length > 0 && <div className="tw sep"><table className="tar"><thead><tr><th>Producto</th><th className="der">Hay</th><th>Estado</th><th className="der">Avisar en<Q a="Cuando quede esta cantidad o menos, te avisamos." /></th>{costos && <th className="der">Vale a costo</th>}</tr></thead>
        <tbody>{lista.map(({ x, e, v }) => <tr key={x.id}><td><div className="prod"><Dibujo de={x} categorias={categorias} /><div>{edita ? <button className="link" onClick={() => (location.hash = 'productos/' + x.id)}>{x.nombre}</button> : x.nombre}<small>{categorias.find((c) => c.id === x.categoria_id)?.nombre}</small></div></div></td>
          <td className={'der ayu' + (x.stock < 0 ? ' neg' : '')} data-t="Hay"><b className="enorme2">{cant(x.stock, x.por_kilo)}</b></td>
          <td className="ayu" data-t="Estado"><span className={'pil ' + PIL[e][0]}>{PIL[e][1]}</span>{e === 'revisar' && <> <Q a="Se vendió más de lo ingresado. Cuenta cuánto hay y corrígelo." /></>}</td>
          <td className="der ayu" data-t="Avisar en">{x.stock_min > 0 ? cant(x.stock_min, x.por_kilo) : <span className="meta">Sin aviso</span>}</td>
          {costos && <td className="der ayu" data-t="Vale a costo">{x.stock <= 0 || !d.datos ? <span className="meta">–</span> : v == null ? <span className="meta">Sin costo</span> : p(v)}</td>}</tr>)}</tbody></table></div>}
      {!lista.length && <div className="sep" role="status"><p className="meta">{!todos.length ? 'Todavía no hay productos. Aparecen aquí al crearlos o registrar una factura.' : busca.trim() ? 'No encontramos ese producto.' : 'No hay productos con este filtro.'}</p>{todos.length > 0 && <button className="btn sec sep" onClick={() => ver('')}>Ver todos</button>}</div>}</div></>;
}
