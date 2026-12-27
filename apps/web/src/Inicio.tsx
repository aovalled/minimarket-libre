import { useEffect, useState } from 'react';
import { MEDIOS, NOMBRE_MEDIO, diaCL, horaCL, puede, turnoAtrasado, type Medio } from '#domain';
import { TarjetaGuia } from './Guia';
import { Avance } from './Plata';
import { pedir, refrescar, useTienda } from './tienda';
import { Cabecera, Espera, Fallo, Q, cant, fecha, finDe, p, porCerrar, useAccion, useDatos } from './ui';

type Datos = { dia: string; ventas: { n: number; total: number }; medios: { medio: Medio; monto: number }[]; ganancia: { gana: number; sin_costo: number } | null; turnos: { numero: number; abierto_en: number; cerrado_en: number | null; nombre: string }[]; boletas: number; stock: { nombre: string; stock: number; por_kilo: number }[]; facturas: { id: string; vence: string; proveedor: string; debe: number }[] };
export const COLOR: Record<Medio, string> = { efectivo: '#1f3a5f', debito: '#5b8fc9', credito: '#f4b63f', transferencia: '#a994c4', fiado: '#d9694f' };
export function Inicio() {
  const { yo, vista, cola } = useTienda(), d = useDatos<Datos>('/inicio'), meta = useDatos<{ minima_con_iva: number | null }>(puede(yo!.rol, 'ver_plata') ? '/plata/meta' : null).datos?.minima_con_iva, x = d.datos, t = vista.turno, hoy = diaCL(), { cargar } = d;
  useEffect(() => { if (!cola.length) void cargar(); }, [cola.length, cargar]);
  if (!x) return <><Cabecera titulo={`Hola, ${yo!.nombre}`} ayuda="Aquí ves cómo va el día y qué falta por resolver." /><Espera d={d} /></>;
  const suma = x.medios.reduce((s, m) => s + m.monto, 0), ir = (h: string) => () => { location.hash = h; };
  return <><Cabecera titulo={`Hola, ${yo!.nombre}`} ayuda="Aquí ves cómo va el día y qué falta por resolver." /><TarjetaGuia />
    <div className="kpis"><div className="osc g"><span className="e">Vendiste hoy<Q a="Suma de las ventas de todos los turnos de hoy, con IVA." /></span><b>{p(x.ventas.total)}</b><small>{x.ventas.n} {x.ventas.n === 1 ? 'venta' : 'ventas'}</small>{!!meta && <><Avance va={x.ventas.total} meta={meta} /><small>{x.ventas.total >= meta ? `Meta de ${p(meta)} cumplida` : `Faltan ${p(meta - x.ventas.total)} para la meta de ${p(meta)}`}</small></>}</div>
      {x.ganancia && <div className="lim g"><span className="e">Ganaste hoy<Q a="Ventas sin IVA menos lo que costaron los productos. No descuenta arriendo ni luz." /></span><b>{p(x.ganancia.gana)}</b><small>{x.ganancia.sin_costo ? `Falta el costo en ${x.ganancia.sin_costo} de lo vendido` : 'Antes de gastos'}</small></div>}
      <div><span className="e">Turnos de hoy<Q a="Quién abrió la caja y a qué hora. Puedes abrir los turnos que quieras." /></span>{!x.turnos.length && <><b>Ninguno</b><small>{vista.turno ? `Sigue abierto el turno ${vista.turno.numero}, de otro día` : 'Falta abrir la caja'}</small></>}{x.turnos.map((y) => <small key={y.numero}><b className="chico">Turno {y.numero} {y.cerrado_en ? 'cerrado' : 'abierto'}</b>{y.nombre}, {horaCL(y.abierto_en)}{y.cerrado_en ? ' a ' + horaCL(y.cerrado_en) : ''}</small>)}</div></div>
    {puede(yo!.rol, 'anotar_plata') && <Hacer />}
    <div className="dos sep"><div className="panel"><div className="t"><h2>Por resolver</h2><Q a="Lo que necesita tu atención, con lo más urgente primero." /></div>
      {t && turnoAtrasado(t.dia) && <button className="f" onClick={ir('turno')}><span className="pil r">Caja</span><span className="x">Falta cerrar el turno del {fecha(t.dia)}</span></button>}
      {!t && <button className="f" onClick={ir('turno')}><span className="pil w">Caja</span><span className="x">Abre un turno para empezar a vender</span></button>}
      {t && !turnoAtrasado(t.dia) && porCerrar(t, vista.config) && <button className="f" onClick={ir('turno')}><span className="pil w">Caja</span><span className="x">El turno {t.numero} termina a las {finDe(t, vista.config)}</span></button>}
      {x.facturas.map((f) => <button className="f" key={f.id} onClick={ir('compras/' + f.id)}><span className={'pil ' + (f.vence <= hoy ? 'r' : 'w')}>{f.vence < hoy ? 'Vencida' : f.vence === hoy ? 'Hoy' : fecha(f.vence).slice(0, 5)}</span><span className="x">{f.vence < hoy ? 'Venció' : 'Vence'} la factura de {f.proveedor}</span><b className="num">{p(f.debe)}</b></button>)}
      {x.stock.map((s) => <div className="f" key={s.nombre}><span className={'pil ' + (s.stock < 0 ? 'r' : 'w')}>Stock</span><span className="x">{s.stock < 0 ? `Revisa ${s.nombre}: se vendió más de lo registrado` : `Quedan ${cant(s.stock, !!s.por_kilo)} de ${s.nombre}`}</span></div>)}
      {x.boletas > 0 && <button className="f" onClick={ir('mas/boletas')}><span className="pil w">Boletas</span><span className="x">{x.boletas === 1 ? '1 venta sin boleta marcada' : `${x.boletas} ventas sin boleta marcada`}</span></button>}
      {t && !turnoAtrasado(t.dia) && !porCerrar(t, vista.config) && !x.facturas.length && !x.stock.length && !x.boletas && <p className="f">Todo al día.</p>}</div>
      <div className="panel"><div className="t"><h2>Cómo te pagaron</h2><Q a="Las ventas de hoy según la forma de pago." /></div>
        {suma > 0 && <div className="barra" aria-hidden="true">{MEDIOS.map((m) => { const v = x.medios.find((y) => y.medio === m)?.monto; return v ? <span key={m} style={{ flex: v, background: COLOR[m] }} /> : null; })}</div>}
        {MEDIOS.filter((m) => m !== 'fiado' || x.medios.some((y) => y.medio === m)).map((m) => <div className="f b" key={m}><span className="col" style={{ background: COLOR[m] }} /><span className="x">{NOMBRE_MEDIO[m]}</span><b className="num">{p(x.medios.find((y) => y.medio === m)?.monto ?? 0)}</b></div>)}</div></div></>;
}

type Sugerencia = { clave: string; nivel: 'r' | 'w'; que: string; porque: string; ir: string; accion: string; precio?: { id: string; valor: number } };
function Hacer() {
  const d = useDatos<{ conoce: boolean; lista: Sugerencia[] }>('/sugerencias'), a = useAccion(), { vista } = useTienda(), [cambio, setCambio] = useState<{ s: Sugerencia; nombre: string; antes: number } | null>(null);
  const marcar = async (s: Sugerencia, estado: 'hecha' | 'despues' | 'no_aplica') => { await pedir('POST', '/sugerencias', { clave: s.clave, estado }); await d.cargar(); };
  const precio = async (s: Sugerencia, valor: number) => { await pedir('POST', `/productos/${s.precio!.id}/precio`, { precio: valor }); void refrescar(); };
  // Ir a otra pantalla no significa haberlo resuelto: la sugerencia se va sola cuando cambian los datos.
  const ahora = (s: Sugerencia) => (s.precio ? a.hacer(async () => { const x = vista.productos.find((y) => y.id === s.precio!.id); await precio(s, s.precio!.valor); setCambio(x ? { s, nombre: x.nombre, antes: x.precio } : null); await marcar(s, 'hecha'); }) : void (location.hash = s.ir));
  // La primera semana no hay con qué aconsejar: mejor no mostrar nada.
  if (d.datos && !d.datos.conoce && !d.datos.lista.length && !cambio) return null;
  return <div className="panel"><div className="t"><h2>Qué hacer hoy</h2><Q a="Hasta tres consejos calculados con los datos de tu tienda." /></div><Fallo de={a.error} />
    {cambio && <p className="aviso num" role="status">{cambio.nombre} ahora cuesta {p(cambio.s.precio!.valor)}. <button className="link" disabled={a.ocupado} onClick={() => a.hacer(async () => { await precio(cambio.s, cambio.antes); setCambio(null); await marcar(cambio.s, 'despues'); })}>Volver a {p(cambio.antes)}</button></p>}
    {!d.datos ? <Espera d={d} /> : <>{d.datos.lista.map((s) => <div className="sug" key={s.clave}><div className="fila"><span className={'pil ' + s.nivel}>{s.nivel === 'r' ? 'Urgente' : 'Importante'}</span><span className="x"><b>{s.que}</b><br /><span className="meta num">{s.porque}</span></span></div>
      <div className="fila"><button className="btn num" disabled={a.ocupado} onClick={() => ahora(s)}>Hacer ahora: {s.accion[0].toLowerCase() + s.accion.slice(1)}</button><button className="link" disabled={a.ocupado} onClick={() => a.hacer(() => marcar(s, 'despues'))}>Recordar después</button><button className="link" disabled={a.ocupado} onClick={() => a.hacer(() => marcar(s, 'no_aplica'))}>No aplica</button></div></div>)}
      {!d.datos.lista.length && <p>Nada urgente por ahora.</p>}{!d.datos.conoce && <p className="meta">Todavía estoy conociendo el negocio. Con dos semanas de ventas habrá mejores consejos.</p>}</>}</div>;
}
