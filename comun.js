// Cálculo, almacenamiento y sincronización (lo usan la app y el dashboard)
const BASE = {
  kg_grano: 80, precio_grano: 20,
  merma_tostado: 13, merma_descascarillado: 14, merma_molienda: 1, merma_conchado: 0,
  tar_tostado: 1.8, tar_descascarillado: 0.7, tar_molienda: 0, tar_conchado: 2.5,
  kg_balde: 20, precio_balde: 5, precio_bolsa: 1,
  utilidad: 50, impuesto: 1.5, dias: 2
};
const IGV = 0.18;
const ETAPAS = [['tostado','Tostado'],['descascarillado','Descascarillado'],['molienda','Molienda por fricción'],['conchado','Conchado de piedras']];

function calcular(p) {
  let kg = p.kg_grano, tarifa = 0;
  const etapas = ETAPAS.map(([k, nombre]) => {
    const entrada = kg, costo = entrada * p['tar_' + k];   // tarifa CITE por kg que ENTRA a la etapa
    kg = entrada * (1 - p['merma_' + k] / 100);
    tarifa += costo;
    return { nombre, entrada, salida: kg, costo };
  });
  const envases = kg > 0 ? Math.ceil(kg / p.kg_balde - 1e-9) : 0;
  const costo_grano = p.kg_grano * p.precio_grano;
  const costo_envases = envases * (p.precio_balde + p.precio_bolsa);
  const total = costo_grano + tarifa + costo_envases;
  const costo_kg = kg > 0 ? total / kg : 0;
  const precio_kg = costo_kg * (1 + p.utilidad / 100) * (1 + p.impuesto / 100);
  return { etapas, kg_pasta: kg, envases, costo_grano, costo_cite: tarifa, costo_envases, total, costo_kg,
    precio_kg, precio_kg_igv: precio_kg * (1 + IGV),
    ganancia_kg: costo_kg * p.utilidad / 100, ganancia_lote: total * p.utilidad / 100,
    rendimiento: p.kg_grano > 0 ? kg / p.kg_grano * 100 : 0 };
}

const soles = n => 'S/ ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n, d = 2) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fechaPE = iso => String(iso).split('-').reverse().join('/');
const hoyISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const CLAVE = 'riqueza_datos_v1';
function leerLocal() {
  try { const d = JSON.parse(localStorage.getItem(CLAVE)); if (d && d.lotes && d.ventas) return d; } catch (e) {}
  return { lotes: [], ventas: [] };
}
function guardarLocal(d) {
  try { localStorage.setItem(CLAVE, JSON.stringify(d)); return true; }
  catch (e) { alert('No se pudo guardar en este equipo. Revisa que el navegador no esté en modo incógnito.'); return false; }
}

async function api(params) {
  const r = await fetch(APPS_SCRIPT_URL + '?' + new URLSearchParams(params));
  const j = await r.json();
  if (j.status !== 'ok') throw new Error(j.mensaje || 'error');
  return j;
}

// 1) envía lo pendiente  2) trae la hoja (que manda: lo borrado en la hoja desaparece aquí)
let enCurso = null;
function sincronizar() {
  if (!enCurso) enCurso = sincronizar_().finally(() => enCurso = null);
  return enCurso;
}
async function sincronizar_() {
  if (!APPS_SCRIPT_URL) return 'Sin conexión a Google Sheets: los datos quedan solo en este equipo.';
  try {
    for (const tipo of ['lotes', 'ventas']) {
      for (const reg of leerLocal()[tipo].filter(r => r.pendiente)) {
        const { pendiente, ...limpio } = reg;
        const res = await api({ action: 'guardar', tipo, data: JSON.stringify(limpio) });
        const d = leerLocal(), x = d[tipo].find(r => r.id === reg.id);
        if (x) {
          delete x.pendiente;
          if (tipo === 'lotes' && res.lote && res.lote !== x.lote) {   // nombre repetido desde otro equipo
            d.ventas.filter(v => v.lote_id === x.id).forEach(v => v.lote = res.lote);
            x.lote = res.lote;
          }
          guardarLocal(d);
        }
      }
    }
    const j = await api({ action: 'datos' });
    const d = leerLocal();
    for (const tipo of ['lotes', 'ventas']) {
      const remotos = j[tipo] || [], ids = new Set(remotos.map(r => String(r.id)));
      d[tipo] = remotos.concat(d[tipo].filter(r => r.pendiente && !ids.has(r.id)));
    }
    guardarLocal(d);
    return 'Sincronizado con Google Sheets ✔';
  } catch (e) {
    return 'No se pudo sincronizar (sin internet o URL incorrecta). Los datos están guardados en este equipo.';
  }
}
