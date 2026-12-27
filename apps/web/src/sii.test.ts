import { deflateRawSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { juntar, leerCsv, leerSii } from './sii';

const doc = (folio: number, tipo = 33) => `<DTE><Documento ID="F${folio}"><Encabezado><IdDoc><TipoDTE>${tipo}</TipoDTE><Folio>${folio}</Folio><FchEmis>2026-11-0${folio}</FchEmis></IdDoc><Emisor><RUTEmisor>76000000-0</RUTEmisor><RznSoc>Ñandú</RznSoc></Emisor><Totales><MntNeto>1000</MntNeto><IVA>190</IVA><MntTotal>1190</MntTotal></Totales></Encabezado><Detalle><NmbItem>Leche</NmbItem><QtyItem>1</QtyItem><MontoItem>1000</MontoItem></Detalle></Documento></DTE>`;
const envio = (...d: string[]) => Buffer.from(`<?xml version="1.0" encoding="ISO-8859-1"?><EnvioDTE>${d.join('')}</EnvioDTE>`, 'latin1');
function zip(archivos: [string, Buffer][]) {
  const cuerpo: Buffer[] = [], indice: Buffer[] = [];
  let pos = 0;
  for (const [n, b] of archivos) {
    const d = deflateRawSync(b), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    cuerpo.push(l, Buffer.from(n), d); indice.push(c, Buffer.from(n)); pos += 30 + n.length + d.length;
  }
  const f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(archivos.length, 10); f.writeUInt32LE(pos, 16);
  return Buffer.concat([...cuerpo, ...indice, f]);
}
const CAB = 'Nro;Tipo Doc;Tipo Compra;RUT Proveedor;Razon Social;Folio;Fecha Docto;Monto Exento;Monto Neto;Monto IVA Recuperable;Monto Iva No Recuperable;Monto Total;Codigo Otro Impuesto;Valor Otro Impuesto';

test('ZIP del SII: varios XML, varias facturas por archivo, sin notas de crédito', async () => {
  const r = await leerSii([new File([zip([['a.xml', envio(doc(1), doc(2))], ['b.xml', envio(doc(3, 61))], ['c.xml', Buffer.from('<x/>')]])], 'respaldo.zip')]);
  expect(r.docs.map((x) => [x.folio, x.proveedor, x.total])).toEqual([['1', 'Ñandú', 1190], ['2', 'Ñandú', 1190]]);
  expect([r.notas, r.malos]).toEqual([1, ['c.xml']]);
});
test('CSV: otros impuestos en dos líneas y sin la columna de tipo', () => {
  const filas = '\n1;33;Del Giro;76000000-0;Ñandú;0001;01/11/2026;0;1000;190;;1490;271;200;\n;33;Del Giro;76000000-0;Ñandú;0001;01/11/2026;;;;;;27;100;\n2;61;Del Giro;76000000-0;Ñandú;9;02/11/2026;0;10;2;;12;;;';
  const r = leerCsv(CAB + filas);
  expect(r).toMatchObject({ notas: 1, docs: [{ k: '760000000-factura-1', fecha: '2026-11-01', total: 1490, otros: 300 }] });
  expect(leerCsv((CAB + filas.split('\n2;')[0]).replace('Tipo Doc;', '').replaceAll(';33;', ';'), 'RCV_202611_33.csv').docs[0]).toEqual(r.docs[0]);
  expect(() => leerCsv('a;b\n1;2')).toThrow('Registro de Compras');
});
test('el XML completa lo que vino en el CSV y no se pierde al subir el CSV otra vez', () => {
  const csv = { k: 'x', tipo: 'factura' as const, folio: '1', fecha: '2026-11-02', rut: '', proveedor: '', otros: 0, total: 1 }, xml = { ...csv, xml: '<DTE/>' };
  expect(juntar([csv], [xml])).toEqual([xml]);
  expect(juntar([xml], [csv, { ...csv, k: 'y', fecha: '2026-11-01' }]).map((x) => [x.k, !!x.xml])).toEqual([['y', false], ['x', true]]);
});
