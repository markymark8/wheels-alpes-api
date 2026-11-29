
const API_BASE = 'https://wheels-alpes-api.onrender.com';

async function api(metodo, ruta, cuerpo) {
  const opciones = { method: metodo, headers: { 'Content-Type': 'application/json' } };
  if (cuerpo !== undefined) opciones.body = JSON.stringify(cuerpo);
  let res;
  try {
    res = await fetch(API_BASE + ruta, opciones);
  } catch (e) {
    mostrarError('No se pudo conectar con la API (¿Render está despertando? intente de nuevo en unos segundos).');
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let msg = data.detail;
    if (Array.isArray(msg)) msg = msg.map(d => `${d.loc?.slice(-1)[0]}: ${d.msg}`).join(' | ');
    mostrarError(msg || `Error ${res.status}`);
    throw new Error(msg);
  }
  return data;
}
const enc = encodeURIComponent;

let _nombresConductores = null;
async function nombresConductores() {
  if (_nombresConductores === null) {
    try {
      _nombresConductores = await apex.server.process('NOMBRES_CONDUCTORES', {}, { dataType: 'json' });
    } catch (e) {
      console.warn('NOMBRES_CONDUCTORES no disponible; se mostrará el documento', e);
      _nombresConductores = {};
    }
  }
  return _nombresConductores;
}

function mostrarError(msg) {
  apex.message.clearErrors();
  apex.message.showErrors([{ type: 'error', location: 'page', message: msg, unsafe: false }]);
}

function mostrarOk(msg) {
  apex.message.showPageSuccess(msg);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function estrellas(n) {
  n = Math.round(n || 0);
  return '<span class="wa-stars">' + '★'.repeat(n) + '<span class="wa-off">' + '★'.repeat(5 - n) + '</span></span>';
}

function fecha(iso) {
  return iso ? new Date(iso).toLocaleDateString('es-CO', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
}

function badgeEstado(estado) {
  return `<span class="wa-badge wa-${esc(estado)}">${esc(estado)}</span>`;
}

function cargando(idContenedor) {
  document.getElementById(idContenedor).innerHTML = '<p class="wa-muted">Cargando…</p>';
}

function llenarSelect(itemName, opciones, textoVacio) {
  const sel = document.getElementById(itemName);
  sel.innerHTML = (textoVacio ? `<option value="">${esc(textoVacio)}</option>` : '') +
    opciones.map(o => `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join('');
}

(function () {
  const css = `
  .wa-card{border:1px solid #ddd;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#fff}
  .wa-head{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .wa-muted{color:#888;font-size:.85em}
  .wa-stars{color:#f5a623;letter-spacing:1px}.wa-off{color:#ddd}
  .wa-badge{padding:2px 8px;border-radius:10px;font-size:.75em;text-transform:uppercase}
  .wa-publicada{background:#e3f4e6;color:#1b7a32}.wa-eliminada{background:#fde4e4;color:#b42318}
  .wa-destacada{background:#fff4d6;color:#8a5a00}
  .wa-respuesta{margin-top:8px;padding:8px 10px;background:#f4f6fa;border-left:3px solid #3b6fd8;border-radius:4px}
  .wa-acciones{margin-top:8px;display:flex;gap:6px;flex-wrap:wrap}
  .wa-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
  .wa-kpi{border:1px solid #ddd;border-radius:8px;padding:14px;background:#fff}
  .wa-kpi b{display:block;font-size:1.8em;margin-top:4px}
  .wa-tabla{width:100%;border-collapse:collapse}.wa-tabla th,.wa-tabla td{padding:8px;border-bottom:1px solid #eee;text-align:left}
  .wa-bajo{background:#fff1f0}
  .wa-pag{display:flex;gap:8px;align-items:center;margin-top:8px}
  textarea.wa-input{width:100%;min-height:60px}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
})();
