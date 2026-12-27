import { useRef, useState } from 'react';
import { GASTOS, diaCL, diasDelMes, horaCL, mesDe, mesMas, neto, puede, type Gasto } from '#domain';
import { pedir, refrescar, useTienda } from './tienda';
import { Borrar, Cabecera, Campo, Chk, Dialogo, Espera, Fallo, Plata as Pesos, Q, ZonaBorrar, fecha, p, pct, useAccion, useDatos } from './ui';
import './plata.css';

type Impuesto = { mes: string; ventas: number; compras: number; remanente: number; iva: number; ppm: number | null; estimado: number; declarado: number | null; pagado: boolean };
type Datos = { mes: string; fiado: number; datos: { caja: number; guardado: number; banco: number | null; mp: number | null; por_llegar: number; deudas30: number; fijos_pendientes: number; ventas_netas: number; costo: number; gastos: number; mermas: number };
  disponible: number; apartado: number; libre: number; dias: number | null; bruta: number; utilidad: number; margen: number | null; minima_con_iva: number | null; duena: number; impuestos: Impuesto[]; dia_impuesto: number;
  contado_en: number | null; banco_en: number | null; mp_en: number | null; faltan: string[]; por_confirmar: boolean };
type Medio = 'caja' | 'guardado' | 'banco';
type Fijo = { id: string; nombre: string; categoria: Gasto; monto: number; dia: number; activo: number; pagado: number };
type GastoL = { id: string; tipo: 'gasto' | 'duena'; categoria: Gasto; detalle: string; monto: number; iva: number; medio: Medio; fecha: string; nombre: string };
const MEDIO: Record<Medio, string> = { banco: 'Banco', guardado: 'Efectivo guardado', caja: 'Caja' };
const cuando = (ms: number) => `${fecha(diaCL(ms)).slice(0, 5)}, ${horaCL(ms)}`;
export const nombreMes = (m: string) => { const s = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T12:00:00Z')); return s[0].toUpperCase() + s.slice(1); };
export const Mes = ({ valor, cambia }: { valor: string; cambia: (m: string) => void }) => <select className="campo mesel fin" aria-label="Mes" value={valor} onChange={(e) => cambia(e.target.value)}>{Array.from({ length: 24 }, (_, i) => mesMas(mesDe(diaCL()), -i)).map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>;
export const Avance = ({ va, meta }: { va: number; meta: number }) => <div className="meta-b" aria-hidden="true"><span style={{ width: Math.min(100, (va / meta) * 100) + '%' }} /></div>;
const Con = ({ valor, cambia }: { valor: Medio; cambia: (m: Medio) => void }) => <Campo de="Se paga con" ayuda="De dónde sale la plata: banco, efectivo guardado o caja."><select className="campo" value={valor} onChange={(e) => cambia(e.target.value as Medio)}>{(Object.keys(MEDIO) as Medio[]).map((m) => <option key={m} value={m}>{MEDIO[m]}</option>)}</select></Campo>;

const TABS = [['', 'Resumen'], ['gastos', 'Gastos'], ['impuestos', 'Impuestos'], ['metas', 'Metas']] as const;
export function Plata({ sub = '' }: { sub?: string }) {
  const { yo } = useTienda(), edita = puede(yo!.rol, 'anotar_plata'), a = TABS.some(([k]) => k === sub) ? sub : '';
  return <><Cabecera titulo="Mi plata" ayuda="Cuánta plata hay, cuánta ya tiene dueño y cuánta puedes usar." />
    <div className="tabs">{TABS.map(([k, n]) => <button key={k} aria-pressed={k === a} onClick={() => (location.hash = k ? 'plata/' + k : 'plata')}>{n}</button>)}</div>
    {a === 'gastos' ? <Gastos edita={edita} /> : a === 'impuestos' ? <Impuestos edita={edita} /> : a === 'metas' ? <Metas /> : <Resumen edita={edita} />}</>;
}

/** Cada dato que falta y dónde se completa. El texto viene de la API. */
const FALTA: [string, string, string][] = [['banco', 'Escribir saldo del banco', 'banco'], ['tarjetas', 'Escribir saldo de la máquina', 'mp'], ['gastos fijos', 'Agregar gastos fijos', '#plata/gastos'], ['PPM', 'Ir a Ajustes', '#mas/ajustes'], ['costo', 'Registrar una compra', '#compras']];
function Resumen({ edita }: { edita: boolean }) {
  const d = useDatos<Datos>('/plata'), m = useDatos<{ en: number; que: string; donde: string; monto: number; borra: string | null }[]>('/plata/movimientos'), [ver, setVer] = useState<'banco' | 'mp' | 'deposito' | null>(null), x = d.datos;
  if (!x) return <Espera d={d} />;
  const k = x.datos, listo = async () => { setVer(null); await Promise.all([d.cargar(), m.cargar()]); };
  const cuenta = (n: string, v: number | null, pie: string, boton?: [string, 'banco' | 'mp' | 'deposito']) => <div className="f"><span className="x"><b>{n}</b><br /><span className="meta">{pie}</span></span>{edita && boton && <button className="link" onClick={() => setVer(boton[1])}>{boton[0]}</button>}<b className="num">{v == null ? 'Falta' : p(v)}</b></div>;
  const fila = (n: string, v: number, tot = false) => <><span className={tot ? 'tot' : ''}>{n}</span><span className={'der' + (tot ? ' tot' : '') + (tot && v < 0 ? ' neg' : '')}>{p(v)}</span></>;
  return <><div className="kpis pl"><div className="osc g"><span className="e">Libre para usar<Q a="Lo que queda después de impuestos, deudas de 30 días y gastos fijos." /></span><b>{p(x.libre)}</b><small>{x.libre < 0 ? 'Lo comprometido supera lo que hay' : x.faltan.length ? 'Con lo que está anotado' : 'Ya sin lo comprometido'}</small></div>
      <div className="lim g"><span className="e">Tienes hoy<Q a="Caja, efectivo guardado, banco y máquina de tarjetas, todo sumado." /></span><b>{p(x.disponible)}</b><small>{p(x.apartado)} apartado para impuestos</small></div>
      <div><span className="e">Días de tranquilidad<Q a="Cuántos días cubres los gastos fijos si no vendieras nada." /></span><b>{x.dias ?? '–'}</b><small>{x.dias == null ? 'Faltan los gastos fijos' : x.dias === 1 ? 'día' : 'días'}</small></div>
      <div><span className="e">Venta mínima al día<Q a="Lo que hay que vender por día para cubrir los gastos fijos." /></span><b>{x.minima_con_iva == null ? '–' : p(x.minima_con_iva)}</b><small>{x.minima_con_iva == null ? 'Faltan costos o gastos fijos' : 'Con IVA incluido'}</small></div></div>
    {x.por_confirmar && <p className="aviso">Hay un turno de otro día sin cerrar. La plata de la caja está por confirmar.</p>}
    {x.faltan.length > 0 && <div className="panel sep"><div className="t"><h2>Para que las cifras sean exactas</h2><Q a="Mientras falte algo de esto, los números son una aproximación." /></div>
      {x.faltan.map((f) => { const h = FALTA.find(([c]) => f.includes(c)); return <div className="f b" key={f}><span className="pil w">Falta</span><span className="x">{f[0].toUpperCase() + f.slice(1)}</span>{edita && h && <button className="link" onClick={() => (h[2][0] === '#' ? (location.hash = h[2]) : setVer(h[2] as 'banco'))}>{h[1]}</button>}</div>; })}</div>}
    <div className="dos sep"><div className="panel"><div className="t"><h2>Dónde está</h2><Q a="Cada peso en su lugar, con la fecha del último dato." /></div>
        {cuenta('Caja', k.caja, x.contado_en ? `Contada el ${cuando(x.contado_en)}, más movimientos` : 'Todavía no se ha contado')}
        {cuenta('Efectivo guardado', k.guardado, 'Lo que se retira al cerrar cada turno', k.guardado > 0 ? ['Depositar', 'deposito'] : undefined)}
        {cuenta('Banco', k.banco, x.banco_en ? `Saldo escrito el ${cuando(x.banco_en)}, más movimientos` : 'Escribe el saldo que ves en tu banco', ['Actualizar', 'banco'])}
        {cuenta('Máquina de tarjetas', k.mp, x.mp_en ? `Saldo escrito el ${cuando(x.mp_en)}` : 'Lo que tu máquina todavía no pasa al banco. Si te pagan directo al banco, escribe 0', ['Actualizar', 'mp'])}
        {k.por_llegar > 0 && <p className="meta num sep">Además vendiste {p(k.por_llegar)} con tarjeta desde el último saldo de la máquina. No está sumado y falta descontar la comisión.</p>}{x.fiado > 0 && <p className="meta num sep">Te deben {p(x.fiado)} por fiado. No está sumado hasta que paguen.</p>}</div>
      <div><div className="panel"><div className="t"><h2>Cómo se llega a lo libre</h2><Q a="Lo que tienes menos lo que ya está comprometido." /></div><div className="formula num">{fila('Tienes hoy', x.disponible)}{fila('Apartado para impuestos', -x.apartado)}{fila('Facturas de los próximos 30 días', -k.deudas30)}{fila('Gastos fijos que faltan este mes', -k.fijos_pendientes)}{fila('Libre para usar', x.libre, true)}</div></div>
        <div className="panel"><div className="t"><h2>Este mes</h2><Q a="Lo que dejó el negocio, sin IVA y después de los gastos." /></div><div className="formula num">{fila('Ventas sin IVA', k.ventas_netas)}{fila('Costo de lo vendido', -k.costo)}{fila('Gastos', -k.gastos)}{fila('Mermas y consumo', -k.mermas)}{fila('Utilidad', x.utilidad, true)}</div>
          <p className="meta num sep">{x.margen == null ? '' : `En los últimos 30 días el margen fue ${pct(x.margen)}. `}{x.duena > 0 && `Los retiros personales suman ${p(x.duena)} y no cuentan como gasto.`}</p></div></div></div>
    <div className="panel sep"><div className="t"><h2>Movimientos</h2><Q a="Las últimas entradas y salidas de plata, sin contar cada venta." /></div>{!m.datos ? <Espera d={m} /> : m.datos.length ? <div className="tw"><table><thead><tr><th>Cuándo</th><th>Qué pasó</th><th>Dónde</th><th className="der">Monto</th>{edita && <th />}</tr></thead><tbody>{m.datos.map((y, i) => <tr key={i}><td className="ayu">{cuando(y.en)}</td><td>{y.que}</td><td>{y.donde}</td><td className="der"><b>{y.monto > 0 && y.que !== 'Saldo que escribiste' ? '+' : ''}{p(y.monto)}</b></td>{edita && <td className="der">{y.borra && <Borrar que={`${y.que}, ${p(y.monto)}`} ruta={y.borra} listo={listo} aviso={y.donde === 'Caja' ? 'La plata vuelve a la caja.' : undefined} />}</td>}</tr>)}</tbody></table></div> : <p className="meta">Todavía no hay movimientos.</p>}</div>
    {ver && <Anotar que={ver} tope={k.guardado} cerrar={() => setVer(null)} listo={listo} />}</>;
}
function Anotar({ que, tope, cerrar, listo }: { que: 'banco' | 'mp' | 'deposito'; tope: number; cerrar: () => void; listo: () => Promise<void> }) {
  const dep = que === 'deposito', [n, setN] = useState<number | null>(dep ? tope : null), [id] = useState(() => crypto.randomUUID()), a = useAccion();
  return <Dialogo titulo={dep ? 'Depositar en el banco' : que === 'banco' ? 'Saldo del banco' : 'Saldo de la máquina de tarjetas'} ayuda={dep ? 'Pasa efectivo guardado al banco. No es una ganancia ni un gasto.' : 'Copia el saldo que ves ahora en la aplicación.'} cerrar={cerrar}>
    <form onSubmit={a.enviar(async () => { await (dep ? pedir('POST', '/plata/depositos', { id, monto: n }) : pedir('POST', '/plata/saldos', { cuenta: que, monto: n })); await listo(); })}>
      <Campo de={dep ? '¿Cuánto depositaste?' : '¿Cuánto hay ahora?'} pie={dep && `Hay ${p(tope)} guardados.`}><Pesos valor={n} cambia={setN} autoFocus required /></Campo><Fallo de={a.error} /><button className="btn cobrar" disabled={n == null || (dep && !n) || a.ocupado}>Guardar</button></form></Dialogo>;
}

function Gastos({ edita }: { edita: boolean }) {
  const hoy = diaCL(), [mes, setMes] = useState(mesDe(hoy)), d = useDatos<{ gastos: GastoL[]; fijos: Fijo[] }>('/plata/gastos?mes=' + mes), [ver, setVer] = useState<'gasto' | 'duena' | null>(null), [fijo, setFijo] = useState<Fijo | 'nuevo' | null>(null), [medio, setMedio] = useState<Medio>('banco'), a = useAccion(), ids = useRef(new Map<string, string>());
  const x = d.datos, total = (t: string) => x?.gastos.filter((g) => g.tipo === t).reduce((s, g) => s + g.monto, 0) ?? 0, listo = async () => { setVer(null); setFijo(null); await d.cargar(); void refrescar(); };
  const pagar = (f: Fijo) => a.hacer(async () => {
    // El mismo id si se reintenta: el gasto no se anota dos veces.
    const k = f.id + mes, id = ids.current.get(k) ?? crypto.randomUUID();
    ids.current.set(k, id);
    await pedir('POST', '/plata/gastos', { id, tipo: 'gasto', categoria: f.categoria, detalle: f.nombre, monto: f.monto, iva: 0, medio, fijo_id: f.id, fecha: mes === mesDe(hoy) ? hoy : `${mes}-${String(Math.min(f.dia, diasDelMes(mes))).padStart(2, '0')}` });
    ids.current.delete(k); await listo();
  });
  return <><div className="fila acciones">{edita && <><button className="btn" onClick={() => setVer('gasto')}>Anotar gasto</button><button className="btn sec" onClick={() => setVer('duena')}>Retiro personal</button></>}<Mes valor={mes} cambia={setMes} /></div>
    {!x ? <Espera d={d} /> : <><div className="panel"><div className="t"><h2>Gastos fijos</h2><Q a="Lo que se paga todos los meses. Toca Pagar cuando lo pagues." />{edita && <button className="link fin" onClick={() => setFijo('nuevo')}>Agregar gasto fijo</button>}</div>
        {edita && x.fijos.some((f) => !f.pagado) && <div className="campos"><Con valor={medio} cambia={setMedio} /></div>}<Fallo de={a.error} />
        {x.fijos.map((f) => <div className="f" key={f.id}><span className="x">{edita ? <button className="link" onClick={() => setFijo(f)}>{f.nombre}</button> : f.nombre}<br /><span className="meta">Día {f.dia}, {GASTOS[f.categoria]}</span></span><b className="num">{p(f.monto)}</b>{f.pagado ? <span className="pil">Pagado</span> : edita ? <button className="btn" aria-label={`Pagar ${f.nombre}`} disabled={a.ocupado} onClick={() => pagar(f)}>Pagar</button> : <span className="pil w">Pendiente</span>}</div>)}
        {!x.fijos.length && <p className="meta">Agrega arriendo, luz, internet y sueldos. Con eso se calcula cuánto hay que vender.</p>}</div>
      <div className="panel"><div className="t"><h2>Anotado en {nombreMes(mes).toLowerCase()}</h2><Q a="Gastos del negocio y retiros personales, por separado." /></div><p className="num">Gastos <b>{p(total('gasto'))}</b>{total('duena') > 0 && <> · Retiros personales <b>{p(total('duena'))}</b></>}</p>
        {x.gastos.length > 0 && <div className="tw sep"><table><thead><tr><th>Fecha</th><th>Qué fue</th><th>Salió de</th><th className="der">Monto</th>{edita && <th />}</tr></thead><tbody>{x.gastos.map((g) => <tr key={g.id}><td className="ayu">{fecha(g.fecha)}</td><td>{g.detalle || (g.tipo === 'duena' ? 'Retiro personal' : GASTOS[g.categoria])}<small>{g.tipo === 'duena' ? 'Retiro personal' : GASTOS[g.categoria]}, {g.nombre}</small></td><td>{MEDIO[g.medio]}</td><td className="der"><b>{p(g.monto)}</b>{g.iva > 0 && <small>IVA {p(g.iva)}</small>}</td>
          {edita && <td className="der"><Borrar que={g.detalle || GASTOS[g.categoria]} ruta={'plata/gastos/' + g.id} listo={listo} aviso={g.medio === 'caja' ? 'La plata vuelve a la caja.' : undefined} /></td>}</tr>)}</tbody></table></div>}
        {!x.gastos.length && <p className="meta sep">No hay nada anotado en este mes.</p>}</div></>}
    {ver && <FormGasto tipo={ver} cerrar={() => setVer(null)} listo={listo} />}
    {fijo && <FormFijo de={fijo === 'nuevo' ? undefined : fijo} cerrar={() => setFijo(null)} listo={listo} />}
</>;
}
function FormGasto({ tipo, cerrar, listo }: { tipo: 'gasto' | 'duena'; cerrar: () => void; listo: () => Promise<void> }) {
  const [id] = useState(() => crypto.randomUUID()), [f, setF] = useState({ monto: null as number | null, categoria: 'otros' as Gasto, detalle: '', medio: 'banco' as Medio, fecha: diaCL() }), [factura, setFactura] = useState(false), a = useAccion(), pon = (x: Partial<typeof f>) => setF({ ...f, ...x }), duena = tipo === 'duena', iva = !duena && factura && f.monto ? f.monto - neto(f.monto) : 0;
  return <Dialogo titulo={duena ? 'Retiro personal' : 'Anotar gasto'} ayuda={duena ? 'Plata del negocio para la casa. No cuenta como gasto.' : 'Todo lo que se paga y no es mercadería para vender.'} cerrar={cerrar}><form onSubmit={a.enviar(async () => { await pedir('POST', '/plata/gastos', { id, tipo, ...f, detalle: f.detalle.trim(), iva }); await listo(); })}><div className="campos">
    <Campo de="¿Cuánto?"><Pesos valor={f.monto} cambia={(n) => pon({ monto: n })} autoFocus required /></Campo>
    {!duena && <Campo de="Tipo de gasto"><select className="campo" value={f.categoria} onChange={(e) => pon({ categoria: e.target.value as Gasto })}>{(Object.keys(GASTOS) as Gasto[]).map((g) => <option key={g} value={g}>{GASTOS[g]}</option>)}</select></Campo>}
    <Con valor={f.medio} cambia={(medio) => pon({ medio })} /><Campo de="Fecha"><input className="campo" type="date" required max={diaCL()} value={f.fecha} onChange={(e) => pon({ fecha: e.target.value })} /></Campo>
    <Campo de="Detalle (opcional)" ancho><input className="campo" maxLength={200} value={f.detalle} onChange={(e) => pon({ detalle: e.target.value })} /></Campo></div>
    {!duena && <Chk de="Tengo factura a nombre del negocio" ayuda="Con factura se recupera el IVA. Con boleta, no." valor={factura} cambia={setFactura} />}{iva > 0 && <p className="meta num">IVA que se recupera: {p(iva)}</p>}
    <Fallo de={a.error} /><button className="btn cobrar" disabled={!f.monto || a.ocupado}>Guardar</button></form></Dialogo>;
}
function FormFijo({ de, cerrar, listo }: { de?: Fijo; cerrar: () => void; listo: () => Promise<void> }) {
  const [f, setF] = useState({ nombre: de?.nombre ?? '', categoria: de?.categoria ?? ('arriendo' as Gasto), monto: de?.monto ?? (null as number | null), dia: String(de?.dia ?? 5), activo: true }), a = useAccion(), pon = (x: Partial<typeof f>) => setF({ ...f, ...x });
  return <Dialogo titulo={de ? de.nombre : 'Gasto fijo nuevo'} ayuda="Se repite cada mes. Si el monto cambia, escribe un promedio." cerrar={cerrar}><form onSubmit={a.enviar(async () => { await pedir(de ? 'PUT' : 'POST', '/plata/fijos' + (de ? '/' + de.id : ''), { ...f, nombre: f.nombre.trim() || GASTOS[f.categoria], dia: +f.dia }); await listo(); })}><div className="campos">
    <Campo de="Tipo de gasto"><select className="campo" value={f.categoria} onChange={(e) => pon({ categoria: e.target.value as Gasto })}>{(Object.keys(GASTOS) as Gasto[]).map((g) => <option key={g} value={g}>{GASTOS[g]}</option>)}</select></Campo><Campo de="¿Cuánto al mes?"><Pesos valor={f.monto} cambia={(n) => pon({ monto: n })} required /></Campo>
    <Campo de="Nombre (opcional)"><input className="campo" maxLength={80} placeholder={GASTOS[f.categoria]} value={f.nombre} onChange={(e) => pon({ nombre: e.target.value })} /></Campo><Campo de="Día en que se paga"><input className="campo num" type="number" min={1} max={31} required value={f.dia} onChange={(e) => pon({ dia: e.target.value })} /></Campo></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={!f.monto || a.ocupado}>Guardar</button></form>
    {de && <ZonaBorrar que={de.nombre} ruta={'plata/fijos/' + de.id} listo={listo} nota="Deja de contar desde ahora. Lo que ya pagaste queda anotado." />}</Dialogo>;
}

function Impuestos({ edita }: { edita: boolean }) {
  const d = useDatos<Datos>('/plata');
  if (!d.datos) return <Espera d={d} />;
  return <><p className="aviso">Son estimaciones con lo que está registrado. El monto final lo confirma el contador, antes del día {d.datos.dia_impuesto}.</p>
    <div className="dos sep">{[...d.datos.impuestos].reverse().map((i) => <Uno key={i.mes} i={i} cierra={i.mes < d.datos!.mes} edita={edita} cargar={d.cargar} />)}</div></>;
}
function Uno({ i, cierra, edita, cargar }: { i: Impuesto; cierra: boolean; edita: boolean; cargar: () => Promise<void> }) {
  const [rem, setRem] = useState<number | null>(i.remanente), [dec, setDec] = useState(i.declarado), [medio, setMedio] = useState<Medio>('banco'), [ok, setOk] = useState(false), [pago] = useState(() => crypto.randomUUID()), a = useAccion(), monto = i.declarado ?? i.estimado;
  const guardar = (x: { declarado?: number | null; pagado?: boolean }) => pedir('PUT', '/plata/impuestos', { mes: i.mes, remanente: rem ?? 0, declarado: dec, pagado: i.pagado, ...x });
  const fila = (n: string, v: number) => <><span>{n}</span><span className="der">{p(v)}</span></>;
  return <div className="panel"><div className="t"><h2>{nombreMes(i.mes)}</h2><Q a="IVA de tus ventas menos el IVA de compras y gastos con factura." /><span className={'pil fin' + (i.pagado ? '' : ' w')}>{i.pagado ? 'Pagado' : cierra ? 'Por pagar' : 'En curso'}</span></div>
    <div className="formula num">{fila('IVA de las ventas', i.ventas)}{fila('IVA de compras y gastos', -i.compras)}{fila('Remanente del mes anterior', -i.remanente)}{i.ppm == null ? <><span>PPM</span><span className="der">Falta la tasa</span></> : fila('PPM', i.ppm)}<span className="tot">Estimado</span><span className="der tot">{p(i.estimado)}</span></div>
    {i.iva < 0 && <p className="meta num sep">Quedan {p(-i.iva)} de IVA a favor para el mes siguiente.</p>}
    {edita && !i.pagado && <><form className="sep" onSubmit={a.enviar(async () => { setOk(false); await guardar({}); await cargar(); setOk(true); })}><div className="campos"><Campo de="Remanente anterior" ayuda="IVA a favor que viene del mes pasado. Lo da el contador."><Pesos valor={rem} cambia={setRem} placeholder="$0" /></Campo><Campo de="Monto del contador" ayuda="Lo que dice el formulario 29. Reemplaza a la estimación."><Pesos valor={dec} cambia={setDec} placeholder="Todavía no" /></Campo></div><button className="btn sec sep" disabled={a.ocupado}>Guardar datos</button>{ok && <p className="ult" role="status">Guardado.</p>}</form>
      {cierra && <div className="sep"><div className="campos"><Con valor={medio} cambia={setMedio} /></div><button className="btn cobrar" disabled={a.ocupado} onClick={() => a.hacer(async () => { if (monto) await pedir('POST', '/plata/gastos', { id: pago, tipo: 'gasto', categoria: 'impuestos', detalle: `Impuestos de ${nombreMes(i.mes).toLowerCase()}`, monto, iva: 0, medio, fijo_id: null, fecha: diaCL() }); await guardar({ declarado: monto, pagado: true }); await cargar(); })}>{monto ? `Pagué ${p(monto)}` : 'Marcar como declarado'}</button></div>}</>}
    {edita && i.pagado && <><p className="meta sep">Si lo anotaste por error, borra también su pago en Gastos.</p><button className="link" disabled={a.ocupado} onClick={() => a.hacer(async () => { await guardar({ pagado: false }); await cargar(); })}>Todavía no está pagado</button></>}
    <Fallo de={a.error} /></div>;
}

function Metas() {
  const d = useDatos<{ diaria: number | null; mensual: number | null; hoy: number; mes: number; dias: number; faltan: string[] }>('/reportes/metas'), x = d.datos;
  if (!x) return <Espera d={d} />;
  const meta = (n: string, ayuda: string, va: number, m: number | null) => <div className="panel"><div className="t"><h2>{n}</h2><Q a={ayuda} /></div>{m ? <><p className="enorme num">{Math.round((va / m) * 100)}%</p><Avance va={va} meta={m} /><p className="num">Llevas <b>{p(va)}</b> de {p(m)}</p><p className="meta num">{va >= m ? 'Meta cumplida. Lo que viene es ganancia.' : `Faltan ${p(m - va)}.`}</p></> : <><p className="num">Llevas <b>{p(va)}</b></p><p className="meta sep">Para calcular la meta faltan ventas con costo y los gastos fijos.</p><button className="btn sec sep" onClick={() => (location.hash = 'plata/gastos')}>Ver gastos fijos</button></>}</div>;
  return <><div className="dos">{meta('Hoy', 'Venta mínima del día para cubrir los gastos fijos, con IVA.', x.hoy, x.diaria)}{meta('Este mes', 'La venta mínima diaria por los días que abre la tienda.', x.mes, x.mensual)}</div>
    <p className="meta sep">Se calcula con {x.dias} días de atención este mes y el margen de los últimos 30 días.{x.faltan.length > 0 && ` Para afinarla falta ${x.faltan.join(', ')}.`}</p></>;
}
