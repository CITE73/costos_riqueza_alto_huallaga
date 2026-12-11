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
  try { const d = JSON.parse(localStorage.getItem(CLAVE)); if (d && d.lotes && d.ventas) { d.chocolate = d.chocolate || []; return d; } } catch (e) {}
  return { lotes: [], ventas: [], chocolate: [] };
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
  let aviso = '';
  try {
    for (const tipo of ['lotes', 'ventas', 'chocolate']) {
      for (const reg of leerLocal()[tipo].filter(r => r.pendiente)) {
        const { pendiente, ...limpio } = reg;
        let res;
        try { res = await api({ action: 'guardar', tipo, data: JSON.stringify(limpio) }); }
        catch (e) {
          if (tipo === 'chocolate') { aviso = ' Falta actualizar el script de Google para guardar chocolate.'; break; }
          throw e;
        }
        const d = leerLocal(), x = d[tipo].find(r => r.id === reg.id);
        if (x) {
          delete x.pendiente;
          if (res.lote && res.lote !== x.lote) {   // nombre repetido desde otro equipo
            if (tipo === 'lotes') d.ventas.filter(v => v.lote_id === x.id).forEach(v => v.lote = res.lote);
            x.lote = res.lote;
          }
          guardarLocal(d);
        }
      }
    }
    const j = await api({ action: 'datos' });
    const d = leerLocal();
    for (const tipo of ['lotes', 'ventas', 'chocolate']) {
      if (!j[tipo]) continue;                       // script viejo sin esa hoja: se conserva lo local
      const remotos = j[tipo], ids = new Set(remotos.map(r => String(r.id)));
      d[tipo] = remotos.concat(d[tipo].filter(r => r.pendiente && !ids.has(r.id)));
    }
    guardarLocal(d);
    return aviso ? 'Pasta y ventas sincronizadas.' + aviso : 'Sincronizado con Google Sheets ✔';
  } catch (e) {
    return 'No se pudo sincronizar (sin internet o URL incorrecta). Los datos están guardados en este equipo.';
  }
}

// ───── Pasta usada para chocolate (se descuenta de lo disponible del lote) ─────
const usadoChoc = id => leerLocal().chocolate.filter(c => String(c.lote_pasta_id) === String(id)).reduce((s, c) => s + Number(c.kg_pasta || 0), 0);

// ───── Chocolate con leche 40% ─────
const BASE_CHOC = {
  kg_pasta: 10, precio_pasta: 50.33,
  pct_licor: 24.85, pct_azucar: 48.25, pct_manteca: 15.15, pct_leche: 11.75,
  precio_azucar: 4, precio_manteca: 65, precio_leche: 23,
  gramos: 19, precio_bolsa_t: 0.12, precio_caja_t: 0.35, precio_caja48: 3, und_caja: 48,
  merma_refinado: 1, merma_temperado: 1, merma_tableteado: 1,
  tar_temperado: 0.10, tar_tableteado: 0.20, tar_sellado: 0.10,
  refinado_asoc: 1, tar_refinado_cite: 20, cap_tanda: 10.5, horas_tanda: 48,
  kw: 0.52, tarifa_kwh: 0.8, min_form: 0.497, min_ref: 5.964, tarifa_hora: 10, epp_dia: 1.8,
  inv_equipos: 10000, vida: 5, mant_pct: 3,
  fijo_mes: 2450, kg_mes: 22.5, cap_mes: 22.5,
  utilidad: 30, impuesto: 1.5
};
function validoChoc(p) {
  return p.kg_pasta > 0 && p.pct_licor > 0 && p.gramos > 0 && p.cap_tanda > 0 && p.und_caja > 0 && p.vida > 0 && p.cap_mes > 0 &&
    p.kg_pasta <= p.cap_mes + 1e-9 &&
    p.merma_refinado < 100 && p.merma_temperado < 100 && p.merma_tableteado < 100 &&
    Math.abs(p.pct_licor + p.pct_azucar + p.pct_manteca + p.pct_leche - 100) < 0.5;
}
function calcularChoc(p) {
  const masa = p.kg_pasta / (p.pct_licor / 100);
  const azucar = masa * p.pct_azucar / 100, manteca = masa * p.pct_manteca / 100, leche = masa * p.pct_leche / 100;
  let kg = masa;
  const etapas = [['Formulación', 0], ['Refinado de bolas', p.merma_refinado], ['Temperado', p.merma_temperado],
    ['Tableteado', p.merma_tableteado], ['Sellado y envase', 0]].map(([nombre, m]) => {
    const entra = kg; kg = entra * (1 - m / 100); return { nombre, entra, sale: kg };
  });
  const tabletas = Math.floor(kg * 1000 / p.gramos + 1e-9);
  const cajas = Math.ceil(tabletas / p.und_caja - 1e-9);
  const tandas = Math.ceil(masa / p.cap_tanda - 1e-9);
  const horas = masa / p.cap_tanda * p.horas_tanda;
  const dias = Math.max(1, Math.ceil(horas / 24 - 1e-9));
  const asoc = p.refinado_asoc ? 1 : 0;
  // Los S/ fijos son del MES: se reparten entre los kg de pasta del mes (incluido este lote); los lotes del mes suman el fijo completo.
  const kgMesEf = Math.min(p.cap_mes, Math.max(p.kg_mes, p.kg_pasta));
  const fraccion = p.kg_pasta / kgMesEf;
  const c = {
    pasta: p.kg_pasta * p.precio_pasta,
    insumos: azucar * p.precio_azucar + manteca * p.precio_manteca + leche * p.precio_leche,
    empaques: tabletas * (p.precio_bolsa_t + p.precio_caja_t) + cajas * p.precio_caja48,
    cite: tabletas * (p.tar_temperado + p.tar_tableteado + p.tar_sellado) + (asoc ? 0 : tandas * p.tar_refinado_cite),
    electricidad: asoc * p.kw * horas * p.tarifa_kwh,
    mano_obra: asoc * masa * (p.min_form + p.min_ref) / 60 * p.tarifa_hora,
    epp: asoc * p.epp_dia * dias,
    depreciacion: asoc * p.inv_equipos / p.vida / 12 / 30 * dias,
    mantenimiento: asoc * p.inv_equipos * p.mant_pct / 100 / 12 / 30 * dias,
    fijo: p.fijo_mes * fraccion
  };
  c.refinado_asoc = c.electricidad + c.mano_obra + c.epp + c.depreciacion + c.mantenimiento;
  const total = c.pasta + c.insumos + c.empaques + c.cite + c.refinado_asoc + c.fijo;
  const costo_t = tabletas > 0 ? total / tabletas : 0;
  const precio_t = costo_t * (1 + p.utilidad / 100) * (1 + p.impuesto / 100);
  return { masa, azucar, manteca, leche, etapas, kg_final: kg, tabletas, cajas, tandas, horas, dias, c, total,
    costo_t, precio_t, precio_t_igv: precio_t * (1 + IGV), precio_caja: precio_t * p.und_caja, precio_caja_igv: precio_t * (1 + IGV) * p.und_caja,
    ganancia_t: costo_t * p.utilidad / 100, ganancia_lote: total * p.utilidad / 100,
    kg_mes_ef: kgMesEf, fraccion_fijo: fraccion };
}
