import { useEffect, useState } from 'react';
import { GASTOS, diaCL, fondoSugerido, horaCL, puede, turnoAtrasado, type Gasto } from '#domain';
import type { Turno as TurnoT } from './aplicar';
import { refrescar, registrar, salir, useTienda } from './tienda';
import { Borrar, Cabecera, Campo, Chk, Dialogo, Fallo, Plata, Q, fecha, p, useAccion, useDatos } from './ui';

const BILLETES = [20000, 10000, 5000, 2000, 1000], MONEDAS = [500, 100, 50, 10];
type Conteo = Record<string, number>;
const sumar = (c: Conteo) => Object.entries(c).reduce((s, [v, n]) => s + +v * n, 0);
function Contar({ conteo, cambia }: { conteo: Conteo; cambia: (c: Conteo) => void }) {
  const fila = (v: number) => <label key={v}><span>{p(v)}</span><input inputMode="numeric" placeholder="0" value={conteo[v] ?? ''} aria-label={`Cantidad de ${p(v)}`} onChange={(e) => { const s = e.target.value.replace(/\D/g, '').slice(0, 5), c = { ...conteo }; if (s) c[v] = +s; else delete c[v]; cambia(c); }} /><span className="der">{p(v * (conteo[v] ?? 0))}</span></label>;
  return <div className="den num"><div>{BILLETES.map(fila)}</div><div>{MONEDAS.map(fila)}</div></div>;
}

type Cerrado = { numero: number; nombre: string; ventas: number; contado: number; diferencia: number; retiro: number; fondo: number };
export function Turno() {
  const { vista: { turno: t } } = useTienda();
  const [listo, setListo] = useState('');
  if (t) return <Abierto key={t.id} t={t} listo={setListo} />;
  // Siempre se puede abrir otro turno, sin límite por día.
  return <><Abrir aviso={listo} /><div className="sep"><Resumen /></div></>;
}
function Resumen() {
  const { cola } = useTienda(), d = useDatos<Cerrado[]>('/turnos/cerrados'), x = d.datos ?? [], s = (k: 'ventas' | 'diferencia' | 'retiro') => x.reduce((t, y) => t + y[k], 0), { cargar } = d;
  useEffect(() => { if (!cola.length) void cargar(); }, [cola.length, cargar]);
  if (d.error) return <p className="meta">El resumen del día aparece cuando vuelva el internet.</p>;
  if (!x.length) return null;
  const dif = (n: number) => <span className={'pil' + (n ? ' r' : '')}>{n ? (n < 0 ? 'Falta ' : 'Sobra ') + p(Math.abs(n)) : 'Cuadra'}</span>;
  return <div className="panel"><div className="t"><h2>Resumen de hoy</h2><Q a="La suma de los turnos que ya se cerraron hoy." /></div><div className="tw"><table><thead><tr><th>Turno</th><th className="der">Ventas</th><th className="der">Efectivo contado</th><th className="der">Diferencia</th><th className="der">Se retiró</th><th className="der">Quedó</th></tr></thead><tbody>
    {x.map((y) => <tr key={y.numero}><td>Turno {y.numero}<small>{y.nombre}</small></td><td className="der">{p(y.ventas)}</td><td className="der">{p(y.contado)}</td><td className="der">{dif(y.diferencia)}</td><td className="der">{p(y.retiro)}</td><td className="der">{p(y.fondo)}</td></tr>)}
    <tr><td><b>Total</b></td><td className="der"><b>{p(s('ventas'))}</b></td><td /><td className="der">{dif(s('diferencia'))}</td><td className="der"><b>{p(s('retiro'))}</b></td><td className="der"><b>{p(x[x.length - 1].fondo)}</b></td></tr></tbody></table></div></div>;
}

function Abrir({ aviso }: { aviso: string }) {
  const { vista: { anterior, config } } = useTienda(), [conteo, setConteo] = useState<Conteo>({}), [nota, setNota] = useState(''), [cero, setCero] = useState(false), a = useAccion();
  const total = sumar(conteo), conto = total > 0 || cero, dif = anterior && conto ? total - anterior.fondo : 0, n = anterior?.dia === diaCL() ? anterior.numero + 1 : 1;
  return <><Cabecera titulo={`Abrir turno ${n}`} ayuda="Cuentas la plata del cajón y con eso se puede vender." />{aviso && <p className="listo num" role="status">{aviso}</p>}<form className="dos ancha" onSubmit={a.enviar(async () => { await registrar({ tipo: 'abrir', cuerpo: { id: crypto.randomUUID(), inicial: total, conteo, nota: nota.trim(), en: Date.now() } }); location.hash = 'vender'; })}>
    <div className="panel"><div className="t"><h2>Cuenta el efectivo</h2><Q a="Escribe cuántos billetes y monedas hay de cada uno." /></div><Contar conteo={conteo} cambia={setConteo} />{!total && <Chk de="El cajón parte vacío, con $0" valor={cero} cambia={setCero} />}</div>
    <div><div className="cont osc num"><div><span>Hay en el cajón</span><b>{p(total)}</b></div>{anterior && <div><span>Quedó del turno anterior <Q a="Lo que se dejó en el cajón al cerrar la última vez." /></span><span>{p(anterior.fondo)}</span></div>}</div>
      {(dif !== 0 || config.fondo_min > 0) && conto && <div className="panel sep">{dif !== 0 && <><p><span className="pil r num">{dif < 0 ? 'Falta ' : 'Sobra '}{p(Math.abs(dif))}</span></p><div className="sep"><Campo de="¿Qué pasó?" ayuda="Una explicación corta. Queda guardada con la diferencia."><input className="campo" maxLength={300} required value={nota} onChange={(e) => setNota(e.target.value)} /></Campo></div></>}
        {total < config.fondo_min && <p className="aviso sep num">Se recomienda partir con al menos {p(config.fondo_min)} para dar vuelto.</p>}</div>}
      <Fallo de={a.error} /><button className="btn cobrar" disabled={!conto || a.ocupado}>Abrir turno {n}</button></div></form></>;
}

function Abierto({ t, listo }: { t: TurnoT; listo: (x: string) => void }) {
  const atrasado = turnoAtrasado(t.dia), [cerrando, setCerrando] = useState(atrasado), [mov, setMov] = useState<'ingreso' | 'retiro' | null>(null), s = t.totales;
  if (cerrando) return <Cerrar t={t} atrasado={atrasado} avisa={listo} volver={() => setCerrando(false)} />;
  const f = (n: string, v: number) => <div className="f b"><span className="x">{n}</span><b className="num">{p(v)}</b></div>;
  return <><Cabecera titulo={`Turno ${t.numero} abierto`} ayuda="La caja está abierta. Aquí anotas plata que entra o sale." />
    <div className="dos"><div className="panel"><div className="t"><h2>Este turno</h2><Q a="Quién abrió la caja, a qué hora y con cuánta plata." /></div><div className="f b"><span className="x">Abrió</span><b>{t.nombre}, {horaCL(t.abierto_en)}</b></div>{f('Partió con', t.inicial)}{f('Entró aparte de ventas', s.ingresos)}{f('Se retiró', s.retiros)}</div>
      <div><div className="dos"><button className="grande l" onClick={() => setMov('ingreso')}><span>Entró plata<small>Por ejemplo, sencillo</small></span></button><button className="grande l" onClick={() => setMov('retiro')}><span>Salió plata<small>Por ejemplo, un gasto</small></span></button></div>
        <button className="grande todo sep" onClick={() => setCerrando(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg><span>Cerrar turno {t.numero}<small>Cuentas la plata y decides quién sigue</small></span></button></div></div>
    <Movimientos />
    {mov && <Movimiento tipo={mov} t={t} cerrar={() => setMov(null)} />}</>;
}
/** Lo que entró y salió aparte de las ventas, para corregir lo anotado por error. */
function Movimientos() {
  const { yo, cola } = useTienda(), d = useDatos<{ id: string; tipo: 'ingreso' | 'retiro'; monto: number; motivo: string; creado_en: number; nombre: string | null }[]>('/turnos/movimientos'), { cargar } = d;
  useEffect(() => { if (!cola.length) void cargar(); }, [cola.length, cargar]);
  if (!d.datos?.length) return null;
  return <div className="panel sep"><div className="t"><h2>Entró y salió de la caja</h2><Q a="Aparte de las ventas. Si anotaste algo mal, bórralo aquí." /></div>{d.datos.map((m) => <div className="f b" key={m.id}><span className="x">{m.motivo}<br /><span className="meta num">{horaCL(m.creado_en)}{m.nombre && `, ${m.nombre}`}</span></span><b className="num">{m.tipo === 'ingreso' ? '+' : '−'}{p(m.monto)}</b>{puede(yo!.rol, 'anotar_plata') && !m.motivo.startsWith('Borrado: ') && <Borrar que={`${m.motivo}, ${p(m.monto)}`} ruta={'turnos/movimientos/' + m.id} listo={async () => { await cargar(); await refrescar(); }} aviso="La caja se corrige sola." />}</div>)}</div>;
}
const SALIDAS = [['gasto', 'Gasto de la tienda'], ['guardado', 'Guardar para depositar'], ['duena', 'Retiro personal']] as const;
function Movimiento({ tipo, t, cerrar }: { tipo: 'ingreso' | 'retiro'; t: TurnoT; cerrar: () => void }) {
  const { yo } = useTienda(), [monto, setMonto] = useState<number | null>(null), [motivo, setMotivo] = useState(''), [clase, setClase] = useState<(typeof SALIDAS)[number][0]>('gasto'), [categoria, setCategoria] = useState<Gasto>('insumos'), a = useAccion();
  const sale = tipo === 'retiro', hay = SALIDAS.filter(([k]) => k !== 'duena' || puede(yo!.rol, 'anotar_plata')), texto = motivo.trim() || (clase === 'gasto' ? GASTOS[categoria] : hay.find(([k]) => k === clase)![1]);
  return <Dialogo titulo={sale ? 'Salió plata' : 'Entró plata'} ayuda="Queda anotado para que la caja cuadre al cerrar." cerrar={cerrar}><form onSubmit={a.enviar(async () => { await registrar({ tipo: 'mov', cuerpo: { id: crypto.randomUUID(), turno_id: t.id, tipo, monto: monto!, motivo: sale ? texto : motivo.trim(), en: Date.now(), ...(sale ? { clase, categoria } : {}) } }); cerrar(); })}>
    {sale && <div className="tabs">{hay.map(([k, n]) => <button type="button" key={k} aria-pressed={clase === k} onClick={() => setClase(k)}>{n}</button>)}</div>}
    <div className="campos"><Campo de="¿Cuánto?" pie={sale && (monto ?? 0) > t.totales.efectivo ? `En la caja debería haber ${p(t.totales.efectivo)}.` : undefined}><Plata valor={monto} cambia={setMonto} autoFocus required /></Campo>
      {sale && clase === 'gasto' && <Campo de="¿En qué?"><select className="campo" value={categoria} onChange={(e) => setCategoria(e.target.value as Gasto)}>{Object.entries(GASTOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>}
      <Campo de={sale ? 'Detalle (opcional)' : '¿De dónde salió?'} ancho><input className="campo" maxLength={200} required={!sale} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo></div><Fallo de={a.error} /><button className="btn cobrar" disabled={!monto || a.ocupado}>Guardar</button></form></Dialogo>;
}

function Cerrar({ t, atrasado, avisa, volver }: { t: TurnoT; atrasado: boolean; avisa: (x: string) => void; volver: () => void }) {
  const { vista: { config } } = useTienda(), [conteo, setConteo] = useState<Conteo>({}), [deb, setDeb] = useState<number | null>(null), [cre, setCre] = useState<number | null>(null);
  const [escrito, setEscrito] = useState<number | null | undefined>(undefined), [nota, setNota] = useState(''), a = useAccion(), s = t.totales, contado = sumar(conteo), conto = Object.keys(conteo).length > 0;
  // Lo que se corrige borra el aviso anterior.
  useEffect(() => a.setError(''), [conteo, deb, cre, escrito, nota]); // eslint-disable-line
  // Las tarjetas sin ventas no se preguntan. null: todavía no se escribe.
  const debito = deb ?? (s.debito ? null : 0), credito = cre ?? (s.credito ? null : 0), vendido = s.ventas_efectivo + s.debito + s.credito + s.transferencia + s.fiado;
  const filas = [['Efectivo', s.efectivo, conto ? contado : null], ['Débito', s.debito, debito], ['Crédito', s.credito, credito]] as const, cuadra = filas.every(([, x, y]) => x === y);
  const sugerido = fondoSugerido(conto ? contado : s.efectivo, t.inicial, config.fondo_min), queda = escrito === undefined ? sugerido : escrito ?? 0, retiro = (conto ? contado : s.efectivo) - queda, listo = conto && debito != null && credito != null, pideNota = (listo && !cuadra) || atrasado || queda === 0;
  const cerrar = (como: 'solo' | 'yo' | 'otra') => a.hacer(async () => {
    if (!conto && s.efectivo > 0) throw new Error('Falta contar los billetes y monedas.');
    if (debito == null || credito == null) throw new Error(`Falta el total de ${debito == null ? 'débito' : 'crédito'} que muestra la máquina.`);
    if (queda > contado) throw new Error('No puede quedar más de lo que contaste.');
    if (((!cuadra && listo) || atrasado || !queda) && !nota.trim()) throw new Error(atrasado ? 'Escribe por qué se cierra atrasado.' : 'Hay una diferencia o el cajón queda vacío. Escribe qué pasó.');
    const en = Date.now();
    await registrar({ tipo: 'cerrar', turno: t.id, cuerpo: { contado, conteo, debito, credito, fondo: queda, nota: nota.trim(), cierra_dia: false, en } },
      ...(como === 'yo' ? [{ tipo: 'abrir' as const, cuerpo: { id: crypto.randomUUID(), inicial: queda, nota: '', en: en + 1 } }] : []));
    if (como === 'yo') location.hash = 'vender';
    if (como !== 'yo') { avisa(`Turno ${t.numero} cerrado. Guarda ${p(contado - queda)} y deja ${p(queda)} en el cajón.`); scrollTo(0, 0); }
    // Sin internet no se puede cambiar de cuenta: el turno siguiente se abre con esta sesión.
    if (como === 'otra') await salir().catch(() => {});
  });
  const solo = <div key="solo"><button className="btn" disabled={a.ocupado} onClick={() => cerrar('solo')}>{atrasado ? 'Cerrar el turno atrasado' : `Cerrar turno ${t.numero}`}</button><Q a="Cierra este turno. Puedes abrir otro cuando quieras." /></div>;
  const siguen = [<div key="yo"><button className="btn sec" disabled={a.ocupado} onClick={() => cerrar('yo')}>Sigo yo en el turno {t.numero + 1}</button><Q a={`Cierra el turno ${t.numero} y abre el ${t.numero + 1} con este mismo conteo.`} /></div>,
    <div key="otra"><button className="btn sec" disabled={a.ocupado} onClick={() => cerrar('otra')}>Entra otra persona</button><Q a="Cierra el turno. Quien sigue entra con su cuenta y cuenta el cajón." /></div>];
  const maquina = (n: string, debe: number, v: number | null, pon: (x: number | null) => void) => <div><label>{n}<Plata valor={v} cambia={pon} placeholder={p(debe)} /></label>{debe > 0 && (v === debe ? <span className="pil">Cuadra</span> : <button type="button" className="sube" onClick={() => pon(debe)}>Sí, son {p(debe)}</button>)}{!debe && <span className="meta">Sin ventas</span>}</div>;
  return <><Cabecera titulo={atrasado ? `Falta cerrar el turno del ${fecha(t.dia)}` : `Cerrar turno ${t.numero}`} ayuda="El sistema dice cuánto debería haber. Tú cuentas y confirmas.">{!atrasado && <button className="btn sec" onClick={volver}>Volver</button>}</Cabecera>
    <div className="dos ancha"><div><div className="panel"><div className="t"><h2>1. Cuenta el efectivo</h2><Q a="Escribe cuántos billetes y monedas hay de cada uno." /><span className="fin meta num">Debería haber <b>{p(s.efectivo)}</b></span></div><Contar conteo={conteo} cambia={setConteo} /></div>
      <div className="panel"><div className="t"><h2>2. Débito y crédito</h2><Q a="Compara con el total que muestra la máquina de tarjetas." /></div><div className="tarj num">{maquina('Débito', s.debito, deb, setDeb)}{maquina('Crédito', s.credito, cre, setCre)}</div></div></div>
      <div><div className="cont osc num"><div className="tot"><span>Vendiste en este turno</span><b>{p(vendido)}</b></div>
        <div className="cuadro"><span /><span className="h">Debería haber</span><span className="h">Hay</span><span className="h" />{filas.map(([n, debe, hay]) => <Dif key={n} n={n} debe={debe} hay={hay} />)}</div>
        <p>Efectivo: {p(t.inicial)} al abrir + {p(s.ventas_efectivo)} en ventas{s.ingresos ? ` + ${p(s.ingresos)} que entró` : ''}{s.retiros ? ` − ${p(s.retiros)} que salió` : ''}.{s.transferencia ? ` Aparte, ${p(s.transferencia)} en transferencias.` : ''}{s.fiado ? ` Se fiaron ${p(s.fiado)}, que no están en la caja.` : ''}</p></div>
        <div className="panel sep"><div className="t"><h2>3. Qué hacer con la plata</h2><Q a="Recomendación para partir el próximo turno con vuelto y guardar el resto." /></div>
          <div className="plan num"><div><span>Deja en el cajón</span><b>{p(queda)}</b></div><div><span>Guarda</span><b className={retiro < 0 ? 'neg' : ''}>{p(retiro)}</b></div></div>
          <div className="sep"><Campo de="¿Dejas otro monto en el cajón?" ayuda="Esa plata queda para dar vuelto. El resto se retira." pie={queda > contado && conto ? 'No puede quedar más de lo que contaste.' : `Recomendado: ${p(sugerido)}${config.fondo_min ? ', el vuelto mínimo de Ajustes' : ', lo mismo con que partiste'}.`}><Plata valor={escrito === undefined ? sugerido : escrito} cambia={setEscrito} /></Campo></div>
          {pideNota && <div className="sep"><Campo de={atrasado ? '¿Por qué se cierra atrasado?' : '¿Qué pasó?'} ayuda="Una explicación corta. Queda guardada con el cierre."><input className="campo" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} /></Campo></div>}
          <Fallo de={a.error} /><div className="op">{atrasado ? solo : [solo, ...siguen]}</div></div></div></div></>;
}
const Dif = ({ n, debe, hay }: { n: string; debe: number; hay: number | null }) => { const d = (hay ?? 0) - debe; return <><span>{n}</span><b>{p(debe)}</b><b>{hay == null ? '–' : p(hay)}</b><span className={'pil' + (hay == null ? ' n' : d ? ' r' : '')}>{hay == null ? 'Por contar' : d ? (d < 0 ? 'Falta ' : 'Sobra ') + p(Math.abs(d)) : 'Cuadra'}</span></>; };
