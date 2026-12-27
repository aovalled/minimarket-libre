import './persona.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cambiarPersona, pedir, salir, useTienda } from './tienda';
import { Campo, Dialogo, Espera, Fallo, Q, useAccion, useDatos } from './ui';

export type Persona = { id: string; nombre: string; pin: number };
export const usePersonas = () => useDatos<Persona[]>('/auth/personas');

export const Fichas = ({ de, elegir }: { de: Persona[]; elegir: (x: Persona) => void }) =>
  <div className="fichas">{de.map((x) => <button type="button" key={x.id} onClick={() => elegir(x)}><b aria-hidden="true">{x.nombre[0].toUpperCase()}</b><span>{x.nombre}{!x.pin && <small>Con contraseña</small>}</span></button>)}</div>;

/** Teclado de 6 números. Envía solo al completar; también sirve el teclado del computador. */
export function Pin({ de, volver, fallo }: { de: Persona; volver: () => void; fallo: () => void }) {
  const [n, setN] = useState(''), a = useAccion();
  const tecla = (k: string) => {
    if (a.ocupado) return;
    const x = k === 'borrar' ? n.slice(0, -1) : n + k;
    a.setError(''); setN(x);
    if (x.length === 6) void a.hacer(async () => { try { await cambiarPersona(de.id, x); } catch (e) { setN(''); fallo(); throw e; } });
  };
  const ult = useRef(tecla);
  ult.current = tecla;
  useEffect(() => {
    // En captura, para que el lector de códigos no tome estos números.
    const f = (e: KeyboardEvent) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key === 'Backspace' ? 'borrar' : /^\d$/.test(e.key) ? e.key : ''; if (k) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) ult.current(k); } };
    addEventListener('keydown', f, true);
    return () => removeEventListener('keydown', f, true);
  }, []);
  return <div className="pin"><div className="t"><h2>PIN de {de.nombre}</h2><Q a="Son 6 números. Con 5 errores se pide la contraseña." /></div>
    <div className="puntitos" role="status" aria-label={`${n.length} de 6 números`}>{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < n.length ? 'si' : ''} />)}</div><Fallo de={a.error} />
    <div className="teclas">{'123456789'.split('').map((k) => <button type="button" key={k} onClick={() => tecla(k)}>{k}</button>)}<button type="button" className="txt" onClick={volver}>Volver</button><button type="button" onClick={() => tecla('0')}>0</button><button type="button" className="txt" onClick={() => tecla('borrar')}>Borrar</button></div></div>;
}

function CrearPin({ listo }: { listo: () => void }) {
  const [clave, setClave] = useState(''), [pin, setPin] = useState(''), [otra, setOtra] = useState(''), a = useAccion();
  const num = (v: string, pon: (s: string) => void) => ({ className: 'campo num', type: 'password', inputMode: 'numeric' as const, autoComplete: 'off', required: true, value: v, onChange: (e: React.ChangeEvent<HTMLInputElement>) => pon(e.target.value.replace(/\D/g, '').slice(0, 6)) });
  return <form onSubmit={a.enviar(async () => { if (pin.length < 6) throw new Error('El PIN tiene 6 números.'); if (pin !== otra) throw new Error('Los dos PIN no son iguales. Escríbelos de nuevo.'); await pedir('POST', '/auth/pin', { clave, pin }); listo(); })}><div className="campos">
    <Campo de="Tu contraseña" ayuda="Se pide para que nadie más cree un PIN a tu nombre." ancho><input className="campo" type="password" autoFocus required autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} /></Campo>
    <Campo de="PIN nuevo" pie="6 números"><input {...num(pin, setPin)} /></Campo><Campo de="Repite el PIN"><input {...num(otra, setOtra)} /></Campo></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado}>Guardar mi PIN</button></form>;
}

/** Botón que abre el cambio de persona. El diálogo va fuera del menú para no tomar sus estilos. */
export function CambiarPersona({ clase, children }: { clase: string; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  return <><button className={clase} onClick={() => setAbierto(true)}>{children}</button>{abierto && createPortal(<Cambio cerrar={() => setAbierto(false)} />, document.body)}</>;
}
function Cambio({ cerrar }: { cerrar: () => void }) {
  const { yo } = useTienda(), d = usePersonas(), a = useAccion(), [ver, setVer] = useState<Persona | 'crear' | null>(null), [aviso, setAviso] = useState('');
  const lista = d.datos?.filter((x) => x.id !== yo?.id), conClave = () => a.hacer(salir);
  return <Dialogo titulo={ver === 'crear' ? 'Mi PIN' : 'Cambiar persona'} ayuda={ver === 'crear' ? 'Sirve solo en los equipos donde ya entraste con tu contraseña.' : 'Cada venta queda a nombre de quien está atendiendo.'} cerrar={() => (ver === 'crear' ? setVer(null) : cerrar())}>
    {ver === 'crear' ? <CrearPin listo={() => { setVer(null); setAviso('Tu PIN quedó listo en este equipo.'); void d.cargar(); }} />
      : ver ? <Pin key={ver.id} de={ver} volver={() => { setVer(null); void d.cargar(); }} fallo={() => void d.cargar()} />
      : <><p>Ahora atiende <b>{yo?.nombre}</b>.</p>{aviso && <p className="aviso sep" role="status">{aviso}</p>}<Fallo de={a.error} />
        <div className="sep">{!lista ? <Espera d={d} /> : lista.length ? <Fichas de={lista} elegir={(x) => (x.pin ? setVer(x) : void conClave())} /> : <p className="meta">Aquí aparecen quienes ya entraron en este equipo con su contraseña.</p>}</div>
        <div className="fila sep"><button className="btn sec" disabled={a.ocupado} onClick={conClave}>Entrar con contraseña</button><button className="btn sec" onClick={() => { setAviso(''); setVer('crear'); }}>{d.datos?.find((x) => x.id === yo?.id)?.pin ? 'Cambiar mi PIN' : 'Crear mi PIN'}</button></div></>}
  </Dialogo>;
}
