import { useEffect, useState } from 'react';
import { api } from './api';
import { Fichas, Pin, usePersonas, type Persona } from './Persona';
import { entrar, nombrar, useTienda } from './tienda';
import { Campo, Fallo, Marca, Pie, plano, useAccion, useDatos } from './ui';

type Instalacion = { pendiente: boolean; llave: boolean; nombre: string };
const VACIO = { llave: '', negocio: '', nombre: '', usuario: '', clave: '' };
/** Primera vez: el nombre de la tienda y la cuenta de quien manda. */
function Instalar({ llave }: { llave: boolean }) {
  const [f, setF] = useState(VACIO), [ver, setVer] = useState(false), [propio, setPropio] = useState(false), a = useAccion();
  // El usuario se propone solo a partir del nombre, hasta que la persona lo cambie.
  const proponer = (nombre: string) => { const u = plano(nombre).replace(/[^a-z0-9]/g, '').slice(0, 40); return u.length < 3 ? '' : u; };
  const campo = (k: keyof typeof VACIO, max: number) => ({ className: 'campo', required: true, maxLength: max, value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return <main className="entrar"><form onSubmit={a.enviar(async () => { await api('POST', '/auth/instalar', f); await entrar(); })}><div className="l"><Marca /></div><div className="c">
    <h1>Crea tu tienda</h1>
    {!llave ? <><p className="aviso">Falta poner la clave de instalación en Cloudflare. Sin ella nadie puede crear la tienda, ni siquiera un extraño.</p><p>En Cloudflare abre tu proyecto, entra a Settings, Variables and Secrets, y agrega un secreto llamado <b>CLAVE_INSTALACION</b> con 12 letras o más. Después vuelve a cargar esta página.</p></> : <>
      <Campo de="Clave de instalación" ayuda="La que inventaste o te mostró la pantalla al instalar. Se usa solo esta vez."><input {...campo('llave', 200)} type={ver ? 'text' : 'password'} autoComplete="off" /></Campo>
      <Campo de="Nombre del negocio"><input {...campo('negocio', 80)} autoComplete="organization" /></Campo>
      <Campo de="Tu nombre"><input {...campo('nombre', 60)} onChange={(e) => setF({ ...f, nombre: e.target.value, ...(propio ? {} : { usuario: proponer(e.target.value) }) })} autoComplete="given-name" /></Campo>
      <Campo de="Usuario para entrar" pie="Letras sin acento, números, punto o guion. Sin espacios."><input {...campo('usuario', 40)} onChange={(e) => { setPropio(true); setF({ ...f, usuario: e.target.value }); }} autoComplete="username" autoCapitalize="none" spellCheck={false} /></Campo>
      <Campo de="Contraseña" pie="Al menos 12 letras. Una frase de varias palabras es fácil de recordar."><input {...campo('clave', 200)} type={ver ? 'text' : 'password'} minLength={12} autoComplete="new-password" /></Campo>
      <label className="chk"><input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} />Mostrar lo que escribo</label>
      <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado}>Crear mi tienda</button></>}
    <Pie /></div></form></main>;
}

export function Acceso({ token }: { token?: string }) {
  const [usuario, setUsuario] = useState(''), [clave, setClave] = useState(''), [ver, setVer] = useState(false), a = useAccion(), { cola } = useTienda(), d = usePersonas(), [con, setCon] = useState<Persona | null>(null), inst = useDatos<Instalacion>(token ? null : '/auth/instalar').datos, rapidas = token ? [] : d.datos?.filter((x) => x.pin) ?? [];
  const enviar = a.enviar(async () => {
    await api('POST', token ? '/auth/clave' : '/auth/entrar', token ? { token, clave } : { usuario: usuario.trim(), clave });
    if (token) history.replaceState(null, '', '/');
    await entrar();
    dispatchEvent(new Event('hashchange'));
  });
  const nombre = inst?.nombre;
  useEffect(() => { if (nombre) void nombrar(nombre).catch(() => {}); }, [nombre]);
  if (inst?.pendiente) return <Instalar llave={inst.llave} />;
  if (con) return <main className="entrar"><form><div className="l"><Marca /></div><div className="c"><Pin de={con} volver={() => { setCon(null); void d.cargar(); }} fallo={() => void d.cargar()} /></div></form></main>;
  return <main className="entrar"><form onSubmit={enviar}><div className="l"><Marca /></div><div className="c">
    <h1>{token ? 'Crea tu contraseña' : 'Entrar'}</h1>
    {rapidas.length > 0 && <><Fichas de={rapidas} elegir={setCon} /><p className="meta">O entra con tu contraseña:</p></>}
    {token ? <p>Usa una frase que recuerdes, de al menos 12 letras. Por ejemplo, varias palabras juntas.</p>
      : <Campo de="Usuario" ayuda="El nombre que te dieron para entrar, sin espacios."><input className="campo" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Campo>}
    <Campo de="Contraseña" ayuda={token ? 'Solo tú la conoces. Nadie más puede verla.' : 'Si la olvidaste, pide un enlace nuevo a la dueña o al dueño.'}><input className="campo" type={ver ? 'text' : 'password'} value={clave} onChange={(e) => setClave(e.target.value)} autoComplete={token ? 'new-password' : 'current-password'} minLength={token ? 12 : undefined} required /></Campo>
    <label className="chk"><input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} />Mostrar contraseña</label>
    {cola.length > 0 && <p className="aviso">Hay {cola.length} registros de {cola[0].nombre} sin subir. Están guardados en este equipo. Se suben cuando entre con su cuenta, o la dueña o el dueño.</p>}
    <Fallo de={a.error} />
    <button className="btn cobrar" disabled={a.ocupado}>{token ? 'Guardar y entrar' : 'Entrar'}</button>
    <Pie /></div></form></main>;
}
