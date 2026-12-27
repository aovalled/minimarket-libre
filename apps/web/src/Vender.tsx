import { useEffect, useMemo, useRef, useState } from 'react';
import { MEDIOS, NOMBRE_MEDIO, costoLinea, necesitaBoleta, neto, normCodigo, puede, redondeoEfectivo, turnoAtrasado, type Medio, type Pago } from '#domain';
import { calculo, type Linea, type Producto, type VentaNueva } from './aplicar';
import { ElegirCliente } from './Clientes';
import { useCodigo } from './codigo';
import { BotonEscanear } from './Escaner';
import { FormProducto } from './Productos';
import { escribir, leer, pedir, sincronizar, tienda, useTienda, vender } from './tienda';
import { Cabecera, Campo, Chk, Dialogo, Dibujo, Fallo, Plata, Q, calza, cant, p, useAccion, useDatos } from './ui';

type Descuento = VentaNueva['descuento'];
type Cliente = { id: string; nombre: string; puntos: number; debe?: number };
type Carro = { lineas: Linea[]; descuento: Descuento; cliente?: Cliente | null; canje?: number };
const VACIO: Carro = { lineas: [], descuento: null };
type Abierto = { t: 'peso'; prod: Producto; i?: number } | { t: 'cantidad'; i: number } | { t: 'monto'; nombre?: string } | { t: 'codigo'; codigo: string } | { t: 'crear'; codigo?: string; nombre?: string } | { t: 'pago' | 'descuento' | 'espera' | 'cliente' } | null;

export function Vender() {
  const { yo, vista, red } = useTienda(), { productos, categorias, turno, config } = vista;
  const [carro, setCarro] = useState<Carro>(VACIO), [espera, setEspera] = useState<Carro[]>([]), [listo, setListo] = useState(false);
  const [busca, setBusca] = useState(''), [cat, setCat] = useState<string | null>(null), [ver, setVer] = useState<Abierto>(null), [ultima, setUltima] = useState<{ total: number; vuelto: number } | null>(null), [aviso, setAviso] = useState(''), venta = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  // La venta a medias sobrevive a un corte de luz o a recargar la página.
  useEffect(() => { void Promise.all([leer<Carro>('carro'), leer<Carro[]>('espera')]).then(([c, w]) => { if (c) setCarro(c); if (w) setEspera(w); setListo(true); }); }, []);
  useEffect(() => { if (listo) void escribir('carro', carro); }, [carro, listo]);
  useEffect(() => { if (listo) void escribir('espera', espera); }, [espera, listo]);
  // Un lector físico escribe como un teclado: la primera tecla lleva al buscador y Enter agrega.
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') && !(e.target as HTMLElement).matches('input,select,textarea')) campo.current?.focus(); };
    addEventListener('keydown', f, true);
    return () => removeEventListener('keydown', f, true);
  }, []);
  // La estrella cambia al tocarla; si no se pudo guardar, vuelve atrás y dice por qué.
  const [estrella, setEstrella] = useState<Record<string, boolean>>({}), [sinFav, setSinFav] = useState('');
  const marcar = async (x: Producto, favorito: boolean) => {
    setSinFav(''); setEstrella((v) => ({ ...v, [x.id]: favorito }));
    try { await pedir('POST', `/productos/${x.id}/favorito`, { favorito }); await sincronizar(); } catch (e) { setSinFav((e as Error).message); }
    setEstrella(({ [x.id]: _, ...v }) => v);
  };
  const codigos = useMemo(() => new Map(productos.flatMap((x) => x.codigos.map((c) => [c, x] as const))), [productos]);
  // Sin favoritos marcados, por ejemplo tras subir una planilla, se muestran todos.
  const hayFav = productos.some((x) => x.favorito);
  const vistos = useMemo(() => (busca.trim() ? productos.filter((x) => calza(`${x.nombre} ${categorias.find((c) => c.id === x.categoria_id)?.nombre}`, busca) || x.codigos.includes(busca.trim())) : productos.filter((x) => (cat ? x.categoria_id === cat : x.favorito || !hayFav))).slice(0, 120), [productos, categorias, busca, cat]);
  const leido = useRef((_: string) => {});
  useCodigo((c) => leido.current(c));
  if (!turno || turnoAtrasado(turno.dia)) return <><Cabecera titulo="Vender" ayuda="Para vender primero hay que abrir la caja contando la plata." />
    <div className="panel vacio"><h2>{turno ? 'Falta cerrar el turno de ayer' : 'Todavía no hay un turno abierto'}</h2><button className="btn" onClick={() => (location.hash = 'turno')}>{turno ? 'Cerrar turno' : 'Abrir turno'}</button></div></>;

  const { lineas, descuento } = carro, canje = carro.cliente && config.puntos_activo ? Math.min(carro.canje ?? 0, calculo(lineas, descuento?.pct).total) : 0, v = calculo(lineas, descuento?.pct, canje);
  const cambiar = (f: (l: Linea[]) => Linea[]) => { setUltima(null); setCarro((c) => { const l = f(c.lineas); return l.length ? { ...c, lineas: l } : VACIO; }); };
  const agregar = (prod: Producto) => {
    setBusca('');
    if (prod.por_kilo) return setVer({ t: 'peso', prod });
    setAviso(`Agregado: ${prod.nombre}`);
    cambiar((l) => { const i = l.findIndex((x) => x.producto?.id === prod.id); return i < 0 ? [...l, { producto: prod, nombre: prod.nombre, precio: prod.precio, cantidad: 1 }] : l.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x)); });
  };
  const poner = (i: number, cantidad: number) => cambiar((l) => l.flatMap((x, j) => (j !== i ? [x] : cantidad > 0 ? [{ ...x, cantidad }] : [])));
  const sumar = (i: number, d: number) => poner(i, lineas[i].cantidad + d);
  // Con un diálogo abierto (cobrando, pesando) un código leído no cambia la venta por detrás.
  const llega = (c: string) => { const x = codigos.get(c); if (x) agregar(x); else { setBusca(''); setVer({ t: 'codigo', codigo: c }); } };
  leido.current = (c) => { if (!ver || ver.t === 'codigo') { setVer(null); llega(c); } };
  const enter = () => {
    const b = normCodigo(busca);
    if (codigos.has(b) || /^\d{6,}$/.test(b)) llega(b);
    else if (b && vistos.length === 1) agregar(vistos[0]);
  };
  const cobrada = (total: number, vuelto: number) => { setCarro(VACIO); setVer(null); setUltima({ total, vuelto }); setAviso(''); scrollTo(0, 0); };
  const cerrar = () => setVer(null);
  return <><Cabecera titulo="Vender" ayuda="Escanea o toca los productos y después toca Cobrar."><BotonEscanear /></Cabecera>
    {ultima && <div className="listo num" role="status"><span>Venta lista, {p(ultima.total)}</span>{ultima.vuelto > 0 && <b>Vuelto {p(ultima.vuelto)}</b>}</div>}
    <div className="vender"><div className="izq"><input ref={campo} className="busca" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enter(); } }} placeholder="Escanea o busca un producto" aria-label="Buscar producto" autoComplete="off" enterKeyHint="search" />
      <div className="cats"><button aria-pressed={!cat} onClick={() => { setCat(null); setBusca(''); }}>{hayFav ? 'Favoritos' : 'Todos'}</button>{categorias.filter((c) => productos.some((x) => x.categoria_id === c.id)).map((c) => <button key={c.id} aria-pressed={cat === c.id} onClick={() => { setCat(c.id); setBusca(''); }}>{c.nombre}</button>)}<button onClick={() => setVer({ t: 'monto' })}>Otro monto</button><Q a="Otro monto vende algo que todavía no está creado como producto." /></div>
      <Fallo de={sinFav} />
      <div className="prods">{vistos.map((x) => { const fav = estrella[x.id] ?? x.favorito; return <div className="carta" key={x.id}><button onClick={() => agregar(x)}><Dibujo de={x} categorias={categorias} clase="foto" /><span className="dat"><span>{x.nombre}</span><b className="num">{p(x.precio)}{x.por_kilo && ' /kg'}</b><span className="meta num">{x.exento ? 'Exento de IVA' : `Sin IVA ${p(neto(x.precio))}`}</span></span></button>
        {puede(yo!.rol, 'editar_productos') && <button className="estrella" aria-label={`Favorito: ${x.nombre}`} aria-pressed={fav} title={fav ? 'Quitar de favoritos' : 'Marcar como favorito'} disabled={x.id in estrella} onClick={() => void marcar(x, !fav)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" /></svg></button>}</div>; })}</div>
      {!vistos.length && <div><p className="meta">{busca.trim() ? 'No encontramos ese producto.' : 'Todavía no hay productos aquí.'}</p>{puede(yo!.rol, 'editar_productos') && <button className="btn sec sep" onClick={() => setVer({ t: 'crear', nombre: busca.trim() })}>{busca.trim() ? `Crear “${busca.trim()}”` : 'Crear un producto'}</button>}</div>}</div>
      <div className="panel venta" ref={venta}><div className="t"><h2>Venta actual</h2><Q a="Lo que lleva el cliente. Con − quitas y con + agregas. Toca el nombre para escribir la cantidad." /><span className="fin">
        {lineas.length > 0 ? <button className="link" onClick={() => { setEspera((w) => [...w, carro]); setCarro(VACIO); }}>Dejar en espera</button> : espera.length > 0 && <button className="link" onClick={() => setVer({ t: 'espera' })}>En espera ({espera.length})</button>}</span></div>
        <ul id="lineas">{lineas.map((l, i) => { const kg = !!l.producto?.por_kilo, paso = kg ? 100 : 1; return <li key={i}><Dibujo de={l.producto} categorias={categorias} />
          <span><button className="nom" onClick={() => setVer(kg ? { t: 'peso', prod: l.producto!, i } : { t: 'cantidad', i })}>{l.nombre}</button><br /><span className="meta num">{l.producto ? cant(l.cantidad, kg) + ' · ' : ''}{p(calculo([l]).total)}</span></span>
          <button aria-label={'Quitar ' + l.nombre} onClick={() => sumar(i, -paso)}>−</button>{l.producto ? <button aria-label={'Agregar ' + l.nombre} onClick={() => sumar(i, paso)}>+</button> : <span />}</li>; })}
          {!lineas.length && <li className="vac meta">Escanea o toca un producto para empezar.</li>}</ul>
        <div className="caja osc num">{puede(yo!.rol, 'descontar') && lineas.length > 0 && <><button className="link blanco" onClick={() => setVer({ t: 'descuento' })}>{descuento ? `Descuento ${descuento.pct}%` : 'Agregar descuento'}</button><span className="s der">{descuento ? '−' + p(v.descuento) : ''}</span></>}
          {(config.puntos_activo || carro.cliente) && lineas.length > 0 && <><button className="link blanco" disabled={!red && !carro.cliente} onClick={() => setVer({ t: 'cliente' })}>{carro.cliente ? carro.cliente.nombre : 'Agregar cliente'}</button><span className="s der">{carro.cliente && config.puntos_activo && (canje ? <button className="link blanco" onClick={() => setCarro((c) => ({ ...c, canje: 0 }))}>Puntos −{p(canje)}, quitar</button> : carro.cliente.puntos >= config.puntos_min && red ? <button className="link blanco" onClick={() => setCarro((c) => ({ ...c, canje: c.cliente!.puntos }))}>Usar {carro.cliente.puntos.toLocaleString('es-CL')} puntos</button> : `${carro.cliente.puntos.toLocaleString('es-CL')} puntos`)}</span></>}
          <span className="s">Neto</span><span className="s der">{p(v.neto)}</span><span className="s">IVA</span><span className="s der">{p(v.iva)}</span><span>Total con IVA <Q a="Lo que paga el cliente. Neto más IVA." /></span><span className="g der">{p(v.total)}</span>
          <button className="btn lima cobrar" disabled={!v.total} onClick={() => setVer({ t: 'pago' })}>Cobrar</button></div></div></div>
    {lineas.length > 0 && <div className="lleva osc cel num"><button className="link blanco" onClick={() => venta.current?.scrollIntoView({ behavior: 'smooth' })}>{lineas.reduce((s, l) => s + (l.producto?.por_kilo ? 1 : l.cantidad), 0)} {lineas.length === 1 && lineas[0].cantidad === 1 ? 'producto' : 'productos'}<b>{p(v.total)}</b><small role="status">{aviso}</small></button><button className="btn lima" disabled={!v.total} onClick={() => setVer({ t: 'pago' })}>Cobrar</button></div>}
    {ver?.t === 'cantidad' && lineas[ver.i] && <Cantidad de={lineas[ver.i]} cerrar={cerrar} listo={(n) => { poner(ver.i, n); cerrar(); }} />}
    {ver?.t === 'peso' && <Peso {...ver} inicial={ver.i != null ? lineas[ver.i].cantidad : null} quitar={ver.i != null ? () => { poner(ver.i!, 0); cerrar(); } : undefined} cerrar={cerrar} listo={(g) => { const { prod, i } = ver; cambiar((l) => (i != null ? l.map((x, j) => (j === i ? { ...x, cantidad: g } : x)) : [...l, { producto: prod, nombre: prod.nombre, precio: prod.precio, cantidad: g }])); cerrar(); }} />}
    {ver?.t === 'monto' && <Monto nombre={ver.nombre} cerrar={cerrar} listo={(nombre, precio) => { cambiar((l) => [...l, { producto: null, nombre, precio, cantidad: 1 }]); cerrar(); }} />}
    {ver?.t === 'codigo' && <Dialogo titulo="Producto nuevo" ayuda="Este código todavía no está asociado a ningún producto." cerrar={cerrar}><p>El código <b className="num">{ver.codigo}</b> no está registrado.</p><div className="op">
      {puede(yo!.rol, 'editar_productos') && <div><button className="btn" onClick={() => setVer({ t: 'crear', codigo: ver.codigo })}>Crear el producto</button><Q a="Le pones nombre y precio, y queda guardado para siempre." /></div>}
      <div><button className="btn sec" onClick={() => setVer({ t: 'monto', nombre: `Código ${ver.codigo}` })}>Vender por monto</button><Q a="Vende ahora con el precio que escribas y lo creas después." /></div></div></Dialogo>}
    {ver?.t === 'crear' && <FormProducto categorias={categorias} codigo={ver.codigo} nombre={ver.nombre} cerrar={cerrar} guardado={async (id) => { cerrar(); await sincronizar(); const x = tienda().base.productos.find((y) => y.id === id); if (x) agregar(x); else setBusca(ver.codigo ?? ver.nombre ?? ''); }} />}
    {ver?.t === 'descuento' && <Descontar actual={descuento} config={config} lineas={lineas} cerrar={cerrar} listo={(d) => { setCarro((c) => ({ ...c, descuento: d })); cerrar(); }} />}
    {ver?.t === 'cliente' && <ElegirCliente cerrar={cerrar} listo={(cliente) => { setCarro((c) => ({ ...c, cliente, canje: 0 })); cerrar(); }} />}
    {ver?.t === 'espera' && <Dialogo titulo="Ventas en espera" ayuda="Ventas que dejaste a medias. Toca una para seguir." cerrar={cerrar}>{espera.map((c, i) => <button className="f" key={i} onClick={() => { setCarro(c); setEspera((w) => w.filter((_, j) => j !== i)); cerrar(); }}><span className="x">{c.lineas.map((l) => l.nombre).join(', ')}</span><b className="num">{p(calculo(c.lineas, c.descuento?.pct).total)}</b></button>)}</Dialogo>}
    {ver?.t === 'pago' && <Cobro carro={{ ...carro, canje }} total={v.total} turno={turno.id} siempre={config.siempre_emite} cerrar={cerrar} listo={cobrada} />}</>;
}

/** Doce panes: se escribe el 12, no se toca doce veces el +. */
function Cantidad({ de, cerrar, listo }: { de: Linea; cerrar: () => void; listo: (n: number) => void }) {
  const [n, setN] = useState(String(de.cantidad));
  return <Dialogo titulo={de.nombre} ayuda="Escribe cuántos lleva." cerrar={cerrar}><form onSubmit={(e) => { e.preventDefault(); if (+n) listo(+n); }}>
    <Campo de="¿Cuántos lleva?"><input className="campo num" inputMode="numeric" autoFocus onFocus={(e) => e.currentTarget.select()} value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, '').slice(0, 4))} /></Campo>
    <p className="enorme num sep">{p(calculo([{ ...de, cantidad: +n }]).total)}</p><button className="btn cobrar" disabled={!+n}>Guardar</button><button type="button" className="link sep" onClick={() => listo(0)}>Quitar de la venta</button></form></Dialogo>;
}
function Peso({ prod, inicial, quitar, cerrar, listo }: { prod: Producto; inicial: number | null; quitar?: () => void; cerrar: () => void; listo: (g: number) => void }) {
  const [g, setG] = useState(inicial ? String(inicial) : ''), n = +g;
  return <Dialogo titulo={prod.nombre} ayuda="Escribe los gramos que marca la balanza." cerrar={cerrar}><form onSubmit={(e) => { e.preventDefault(); if (n) listo(n); }}>
    <div className="rap">{[100, 250, 500, 1000].map((x) => <button type="button" key={x} onClick={() => listo(x)}>{x === 1000 ? '1 kg' : `${x} g`}</button>)}</div>
    <div className="sep"><Campo de="¿Cuántos gramos pesa?"><input className="campo num" inputMode="numeric" autoFocus value={g} onChange={(e) => setG(e.target.value.replace(/\D/g, '').slice(0, 6))} /></Campo></div>
    <p className="enorme num sep">{p(calculo([{ producto: prod, nombre: '', precio: prod.precio, cantidad: n }]).total)}</p><button className="btn cobrar" disabled={!n}>{quitar ? 'Guardar' : 'Agregar'}</button>{quitar && <button type="button" className="link sep" onClick={quitar}>Quitar de la venta</button>}</form></Dialogo>;
}
function Monto({ nombre = '', cerrar, listo }: { nombre?: string; cerrar: () => void; listo: (nombre: string, precio: number) => void }) {
  const [n, setN] = useState(nombre), [m, setM] = useState<number | null>(null);
  return <Dialogo titulo="Otro monto" ayuda="Vende algo que todavía no está creado. No descuenta stock." cerrar={cerrar}><form onSubmit={(e) => { e.preventDefault(); if (m) listo(n.trim() || 'Venta rápida', m); }}><div className="campos">
    <Campo de="Precio con IVA"><Plata valor={m} cambia={setM} autoFocus /></Campo><Campo de="¿Qué es? (opcional)"><input className="campo" maxLength={120} value={n} onChange={(e) => setN(e.target.value)} /></Campo></div><button className="btn cobrar" disabled={!m}>Agregar</button></form></Dialogo>;
}
function Descontar({ actual, config, lineas, cerrar, listo }: { actual: Descuento; config: { descuento_empleado: number; descuento_cliente: number }; lineas: Linea[]; cerrar: () => void; listo: (d: Descuento) => void }) {
  const [tipo, setTipo] = useState(actual?.tipo ?? 'cliente'), de = (t: string) => (t === 'empleado' ? config.descuento_empleado : t === 'cliente' ? config.descuento_cliente : 0);
  const [n, setN] = useState(String(actual?.pct ?? (de('cliente') || ''))), [motivo, setMotivo] = useState(actual?.motivo ?? ''), x = +n;
  // Los costos no se guardan en el equipo: se piden solo aquí, y sin internet no se muestran.
  const costos = useDatos<{ productos: Producto[] }>('/productos').datos?.productos, v = calculo(lineas, x), costo = lineas.map((l) => { const c = costos?.find((y) => y.id === l.producto?.id)?.costo_prom; return c ? costoLinea(c, l.cantidad, l.producto!.por_kilo) : null; }), gana = costo.includes(null) ? null : v.neto - costo.reduce((s: number, c) => s + c!, 0);
  return <Dialogo titulo="Descuento" ayuda="Baja el precio de toda esta venta. Queda anotado en el historial." cerrar={cerrar}><form onSubmit={(e) => { e.preventDefault(); listo({ tipo, pct: x, motivo: motivo.trim() }); }}>
    <div className="tabs">{(['empleado', 'cliente', 'otro'] as const).map((t) => <button type="button" key={t} aria-pressed={tipo === t} onClick={() => { setTipo(t); setN(String(de(t) || '')); }}>{{ empleado: 'Empleado', cliente: 'Cliente', otro: 'Otro' }[t]}</button>)}</div>
    <div className="campos"><Campo de="Porcentaje"><input className="campo num" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Campo><Campo de={tipo === 'otro' ? 'Motivo' : 'Motivo (opcional)'}><input className="campo" maxLength={200} required={tipo === 'otro'} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo></div>
    {x > 0 && <p className="sep num">Baja {p(v.descuento)} y el cliente paga {p(v.total)}. {gana != null && gana >= 0 && <>Ganas {p(gana)} sin IVA.</>}</p>}{x > 0 && gana != null && gana < 0 && <p className="error" role="alert">Con este descuento pierdes {p(-gana)}: queda bajo el costo.</p>}<div className="fila sep">{actual && <button type="button" className="btn sec" onClick={() => listo(null)}>Quitar descuento</button>}<button className="btn x" disabled={!x}>Aplicar</button></div></form></Dialogo>;
}

function Cobro({ carro, total, turno, siempre, cerrar, listo }: { carro: Carro; total: number; turno: string; siempre: boolean; cerrar: () => void; listo: (total: number, vuelto: number) => void }) {
  const [medio, setMedio] = useState<Medio | 'mixto'>('efectivo'), [recibe, setRecibe] = useState<number | null>(null), [mix, setMix] = useState<Record<Medio, number | null>>({ efectivo: null, debito: null, credito: null, transferencia: null, fiado: null }), [cliente, setCliente] = useState(carro.cliente ?? null), [elige, setElige] = useState(false), [boleta, setBoleta] = useState(false), a = useAccion();
  const pagos: Pago[] = medio === 'mixto' ? MEDIOS.flatMap((m) => (mix[m] ? [{ medio: m, monto: mix[m]! }] : [])) : [{ medio, monto: total }];
  const efectivo = redondeoEfectivo(pagos.find((x) => x.medio === 'efectivo')?.monto ?? 0), falta = total - pagos.reduce((s, x) => s + x.monto, 0), hayEfectivo = pagos.some((x) => x.medio === 'efectivo');
  const vuelto = hayEfectivo && recibe != null ? recibe - efectivo : 0, pideBoleta = necesitaBoleta(pagos, siempre), fia = pagos.find((x) => x.medio === 'fiado')?.monto ?? 0;
  const billetes = [1000, 2000, 5000, 10000, 20000].filter((b) => b > efectivo).slice(0, 3);
  const confirmar = () => a.hacer(async () => {
    if (carro.canje && !tienda().red) throw new Error('Para usar puntos se necesita internet. Quita los puntos para cobrar ahora.');
    const venta: VentaNueva = { id: crypto.randomUUID(), turno_id: turno, en: Date.now(), lineas: carro.lineas.map((l) => ({ producto_id: l.producto?.id ?? null, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio })), pagos, descuento: carro.descuento, boleta: boleta && pideBoleta, cliente_id: cliente?.id ?? null, canje: carro.canje ?? 0 };
    await vender({ tipo: 'venta', cuerpo: venta });
    listo(total, vuelto);
  });
  return <Dialogo titulo={`Cobrar ${p(total)}`} ayuda="Elige cómo paga el cliente y confirma." cerrar={cerrar}>
    <div className="mp">{MEDIOS.map((m) => <button key={m} aria-pressed={medio === m} onClick={() => setMedio(m)}>{NOMBRE_MEDIO[m]}</button>)}</div>
    {medio === 'mixto' && <><div className="campos">{MEDIOS.map((m) => <Campo key={m} de={NOMBRE_MEDIO[m]}><Plata valor={mix[m]} cambia={(n) => setMix({ ...mix, [m]: n })} onFocus={() => { if (mix[m] == null && falta > 0 && falta < total) setMix({ ...mix, [m]: falta }); }} /></Campo>)}</div><p className={'sep num' + (falta ? ' neg' : '')} role="status">{falta > 0 ? `Faltan ${p(falta)}` : falta < 0 ? `Sobran ${p(-falta)}` : 'Los montos suman el total.'}</p></>}
    {hayEfectivo && <div className={medio === 'mixto' ? 'sep' : ''}>{efectivo !== pagos.find((x) => x.medio === 'efectivo')!.monto && <p className="meta num">En efectivo se redondea a {p(efectivo)} <Q a="Por ley, el efectivo se redondea a la decena más cercana." /></p>}
      <Campo de="¿Con cuánto paga?" ayuda="Lo que entrega el cliente. Si es justo, déjalo vacío."><Plata valor={recibe} cambia={setRecibe} placeholder={p(efectivo)} /></Campo>
      {medio !== 'mixto' && <div className="rap sep"><button type="button" onClick={() => setRecibe(efectivo)}>Justo</button>{billetes.map((b) => <button type="button" key={b} onClick={() => setRecibe(b)}>{p(b)}</button>)}</div>}
      <p className="sep">Vuelto</p><p className={'enorme num' + (vuelto < 0 ? ' neg' : '')}>{vuelto < 0 ? `Faltan ${p(-vuelto)}` : p(vuelto)}</p></div>}
    {(medio === 'debito' || medio === 'credito') && <><p>Escribe este monto en la máquina de tarjetas y espera que diga aprobado:</p><p className="enorme num">{p(total)}</p></>}
    {medio === 'transferencia' && <><p>Revisa que haya llegado la transferencia por:</p><p className="enorme num">{p(total)}</p></>}
    {fia > 0 && <div className="f b"><span className="x">{cliente ? <><b>{cliente.nombre}</b><br /><span className="meta num">{cliente.debe ? `Ya debe ${p(cliente.debe)}. Quedaría debiendo ${p(cliente.debe + fia)}.` : `Quedaría debiendo ${p(fia)}.`}</span></> : '¿A quién se le fía?'}</span><button type="button" className="btn sec" onClick={() => setElige(true)}>{cliente ? 'Cambiar' : 'Elegir cliente'}</button></div>}
    {elige && <ElegirCliente cerrar={() => setElige(false)} listo={(x) => { setCliente(x); setElige(false); }} />}
    {medio !== 'mixto' && <button className="link" onClick={() => setMedio('mixto')}>Pagar con dos formas distintas</button>}
    {pideBoleta && <Chk de="Boleta hecha" ayuda="Márcalo si ya le diste la boleta. Si no, queda pendiente." valor={boleta} cambia={setBoleta} />}
    <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado || falta !== 0 || vuelto < 0 || (fia > 0 && !cliente)} onClick={confirmar}>{medio === 'debito' || medio === 'credito' ? 'Pago aprobado, confirmar' : medio === 'transferencia' ? 'Llegó, confirmar' : medio === 'fiado' ? 'Anotar fiado' : 'Confirmar venta'}</button></Dialogo>;
}
