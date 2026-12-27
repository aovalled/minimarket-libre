import './modulos.css';
import { useRef, useState } from 'react';
import { diaCL, horaCL, mesDe, puede } from '#domain';
import type { Producto } from './aplicar';
import { BotonEscanear } from './Escaner';
import { Elegir, base, solo } from './Inventario';
import { pedir, refrescar, useTienda } from './tienda';
import { Borrar, Campo, Dibujo, Espera, Fallo, Q, cant, fecha, p, useAccion, useDatos } from './ui';

type Datos = { mes: string; personas: string[]; salidas: { id: number; cantidad: number; motivo: string; persona: string | null; costo?: number; creado_en: number; nombre: string; por_kilo: number; quien: string | null }[] };
/** Lo que la familia saca del negocio: qué, quién y para qué. Baja el stock y no toca la caja. */
export function Casa() {
  const { yo, vista } = useTienda(), { productos, categorias } = vista, [mes, setMes] = useState(mesDe(diaCL())), d = useDatos<Datos>('/casa?mes=' + mes);
  const [ls, setLs] = useState<{ id: string; n: string }[]>([]), [quien, setQuien] = useState(''), [otra, setOtra] = useState(false), [motivo, setMotivo] = useState(''), [aviso, setAviso] = useState(''), a = useAccion(), id = useRef(crypto.randomUUID());
  if (!d.datos) return <Espera d={d} />;
  const filas = ls.flatMap((l) => { const x = productos.find((y) => y.id === l.id); return x ? [{ ...l, x, sale: base(l.n, x.por_kilo) }] : []; });
  const poner = (k: string, n: string) => setLs((v) => v.map((y) => (y.id === k ? { ...y, n } : y)));
  const agregar = (x: Producto) => { setAviso(''); setLs((v) => (v.some((y) => y.id === x.id) ? v.map((y) => (y.id === x.id && !x.por_kilo ? { ...y, n: String((+y.n || 0) + 1) } : y)) : [...v, { id: x.id, n: x.por_kilo ? '' : '1' }])); };
  const cambio = async () => { await d.cargar(); void refrescar(); };
  const guardar = a.enviar(async () => {
    const vacia = filas.find((f) => !f.sale);
    if (vacia) throw new Error(`Falta escribir cuánto sacan de ${vacia.x.nombre}.`);
    if (!quien.trim()) throw new Error('Falta decir quién lo saca.');
    await pedir('POST', '/casa', { id: id.current, persona: quien.trim(), motivo: motivo.trim(), lineas: filas.map((f) => ({ producto_id: f.id, cantidad: f.sale })) });
    id.current = crypto.randomUUID(); setAviso(`Anotado a nombre de ${quien.trim()}.`); setLs([]); setQuien(''); setOtra(false); setMotivo(''); await cambio();
  });
  const costos = puede(yo!.rol, 'ver_costos'), edita = puede(yo!.rol, 'editar_productos'), por = new Map<string, { n: number; costo: number }>();
  for (const s of d.datos.salidas) { const k = s.persona ?? 'Sin nombre', y = por.get(k) ?? { n: 0, costo: 0 }; por.set(k, { n: y.n + 1, costo: y.costo + (s.costo ?? 0) }); }
  const total = d.datos.salidas.reduce((n, s) => n + (s.costo ?? 0), 0);
  return <div className="mod"><div className="dos"><form className="panel" onSubmit={guardar}><div className="t"><h2>¿Qué sacan?</h2><Q a="Baja el stock y queda anotado. No es una venta." /><span className="fin"><BotonEscanear /></span></div>
    <Elegir productos={productos} listo={agregar} />{aviso && <p className="aviso sep" role="status">{aviso}</p>}
    <div className="sep">{filas.map((f) => <div className="linea sincuenta num" key={f.id}><Dibujo de={f.x} categorias={categorias} /><span>{f.x.nombre}<small>Quedan {cant(f.x.stock, f.x.por_kilo)}</small></span>
      <input className="campo num" inputMode={f.x.por_kilo ? 'decimal' : 'numeric'} aria-label={`Cuánto sacan de ${f.x.nombre}${f.x.por_kilo ? ', en kilos' : ''}`} placeholder={f.x.por_kilo ? 'kg' : 'un.'} value={f.n} onChange={(e) => poner(f.id, solo(e.target.value, f.x.por_kilo))} />
      <button type="button" className="quitar" aria-label={`Quitar ${f.x.nombre}`} onClick={() => setLs((v) => v.filter((y) => y.id !== f.id))}>−</button></div>)}</div>
    <div className="sep" role="group" aria-label="¿Quién lo saca?"><b>¿Quién lo saca?</b><div className="cats quienes">{d.datos.personas.map((x) => <button type="button" key={x} aria-pressed={!otra && quien === x} onClick={() => { setOtra(false); setQuien(x); }}>{x}</button>)}<button type="button" aria-pressed={otra} onClick={() => { setOtra(true); setQuien(''); }}>Otra persona</button></div></div>
    <div className="campos sep">{otra && <Campo de="Nombre"><input className="campo" maxLength={60} autoFocus value={quien} onChange={(e) => setQuien(e.target.value)} /></Campo>}<Campo de="¿Para qué? (opcional)"><input className="campo" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Almuerzo, once, la casa" /></Campo></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={!filas.length || a.ocupado}>Anotar y bajar stock</button></form>
    <div className="panel"><div className="t"><h2>Ya sacaron</h2><Q a={costos ? 'Valorizado a lo que costó comprarlo, sin IVA.' : 'Todo lo anotado en el mes elegido.'} /><input className="campo fecha fin" type="month" aria-label="Mes" value={mes} max={mesDe(diaCL())} onChange={(e) => e.target.value && setMes(e.target.value)} /></div>
      {[...por].sort((x, y) => y[1].costo - x[1].costo || y[1].n - x[1].n).map(([k, v]) => <div className="f num" key={k}><span className="x">{k}<br /><span className="meta">{v.n} {v.n === 1 ? 'producto' : 'productos'}</span></span>{costos && <b>{p(v.costo)}</b>}</div>)}
      {costos && por.size > 1 && <div className="f num"><b className="x">Total del mes</b><b>{p(total)}</b></div>}
      {d.datos.salidas.length > 0 ? <div className="tw sep"><table><thead><tr><th>Producto</th><th className="der">Cantidad</th>{costos && <th className="der">Costo</th>}{edita && <th />}</tr></thead><tbody>
        {d.datos.salidas.map((s) => <tr key={s.id}><td>{s.nombre}<small>{s.persona ?? 'Sin nombre'}{s.motivo && `: ${s.motivo}`}, {fecha(diaCL(s.creado_en)).slice(0, 5)} {horaCL(s.creado_en)}{s.quien && s.quien !== s.persona && `, lo anotó ${s.quien}`}</small></td><td className="der">{cant(-s.cantidad, !!s.por_kilo)}</td>{costos && <td className="der">{s.costo ? p(s.costo) : '–'}</td>}{edita && <td className="der"><Borrar que={`${s.nombre} de ${s.persona ?? 'la casa'}`} ruta={'inventario/salidas/' + s.id} listo={cambio} aviso="El stock vuelve a como estaba." /></td>}</tr>)}</tbody></table></div>
        : <p className="meta">Nada anotado este mes.</p>}</div></div></div>;
}
