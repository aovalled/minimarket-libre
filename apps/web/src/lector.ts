import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';

// El lector viaja con la aplicación: ninguna imagen sale del equipo.
prepareZXingModule({ overrides: { locateFile: () => '/zxing.wasm' } });
export const BARRAS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'ITF14'];
export const leerImagen = (x: Blob | ImageData, formatos: string[]): Promise<{ text: string; format: string }[]> =>
  readBarcodes(x, { formats: formatos as ReaderOptions['formats'], tryHarder: true, maxNumberOfSymbols: 4 }).then((r) => r.filter((y) => y.isValid && y.text));

/** Foto más liviana, con el lado mayor en `max` píxeles. Si el navegador no la entiende, queda la original. */
export async function achicar(f: File, max: number): Promise<Blob> {
  const b = await createImageBitmap(f).catch(() => null);
  if (!b) return f;
  const k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok) => c.toBlob((r) => ok(r ?? f), 'image/jpeg', 0.85));
}
