export const CATEGORIAS = [
  "Venta de auto",
  "Seña",
  "Transferencia de auto",
  "Taller / Mantenimiento",
  "Limpieza / Estética",
  "Traslados y combustible",
  "Sueldos",
  "Servicios",
  "Impuestos",
  "Honorarios",
  "Alquiler",
  "Otro",
];

export const MEDIOS_PAGO = ["Efectivo", "Transferencia", "Cheque", "Dólares", "Otro"];

export const ANIO_MIN = 2020;
export const ANIO_MAX = 2030;
export const FECHA_MIN = `${ANIO_MIN}-01-01`;
export const FECHA_MAX = `${ANIO_MAX}-12-31`;

export function fechaHoy() {
  const ahora = new Date();
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  const dia = String(ahora.getDate()).padStart(2, "0");
  return `${ahora.getFullYear()}-${mes}-${dia}`;
}

export function mensajeFecha(iso) {
  const valor = String(iso ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    return "La fecha no es válida. Elegí un día entre 2020 y 2030.";
  }
  const [anio, mes, dia] = valor.split("-").map(Number);
  if (anio < ANIO_MIN || anio > ANIO_MAX) return "El año tiene que estar entre 2020 y 2030.";
  const fecha = new Date(anio, mes - 1, dia);
  const real = fecha.getFullYear() === anio && fecha.getMonth() === mes - 1 && fecha.getDate() === dia;
  if (!real) return "La fecha no es válida. Elegí un día entre 2020 y 2030.";
  return "";
}

export function horaAhora() {
  const ahora = new Date();
  return `${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`;
}

export function formatFechaLarga(iso) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const texto = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(anio, mes - 1, dia));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function formatMonto(valor) {
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valor);
}

export function formatPesos(valor) {
  const signo = valor < 0 ? "-" : "";
  return `${signo}$${formatMonto(Math.abs(valor))}`;
}

export function formatFechaCorta(iso) {
  const [anio, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${anio}`;
}

export function formatFechaNav(iso) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const nombre = new Intl.DateTimeFormat("es-AR", { month: "long" }).format(new Date(anio, mes - 1, dia));
  const mesTitulo = nombre.charAt(0).toUpperCase() + nombre.slice(1);
  return `${dia} de ${mesTitulo}, ${anio}`;
}

export function formatFechaNavCorta(iso) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const nombre = new Intl.DateTimeFormat("es-AR", { month: "short" })
    .format(new Date(anio, mes - 1, dia))
    .replace(".", "")
    .toLowerCase();
  return `${dia} ${nombre} ${anio}`;
}

export function desplazarFecha(iso, dias) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const fecha = new Date(anio, mes - 1, dia);
  fecha.setDate(fecha.getDate() + dias);
  const mm = String(fecha.getMonth() + 1).padStart(2, "0");
  const dd = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mm}-${dd}`;
}

const TEXTO_NO_PERMITIDO = /[^0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ \-/.(),]/g;

export function filtrarTexto(valor) {
  return String(valor ?? "").replace(TEXTO_NO_PERMITIDO, "");
}

export const MONTO_MAX = 999_999_999.99;
const DIGITOS_ENTEROS = 12;

function enteraAcotada(entera) {
  const soloDigitos = entera.replace(/\D/g, "");
  const sinCeros = soloDigitos.replace(/^0+(?=\d)/, "");
  if (sinCeros.length > DIGITOS_ENTEROS) return sinCeros.slice(0, DIGITOS_ENTEROS);
  if (sinCeros !== soloDigitos) return sinCeros || "0";
  return entera;
}

export function filtrarMonto(valor) {
  const crudo = String(valor ?? "").replace(/[^\d.,]/g, "");
  const coma = crudo.indexOf(",");
  const entera = enteraAcotada(coma === -1 ? crudo : crudo.slice(0, coma));
  if (coma === -1) return entera;
  const decimal = crudo
    .slice(coma + 1)
    .replace(/\D/g, "")
    .slice(0, 2);
  return `${entera},${decimal}`;
}

function numeroMonto(texto) {
  const limpio = String(texto ?? "").trim().replace(/\s/g, "");
  if (!/^[0-9.,]+$/.test(limpio)) return null;

  let normal = limpio;
  const tieneComa = limpio.includes(",");
  const tienePunto = limpio.includes(".");

  if (tieneComa && tienePunto) {
    if (!/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio)) return null;
    normal = limpio.replaceAll(".", "").replace(",", ".");
  } else if (tieneComa) {
    if (!/^\d+(,\d{1,2})?$/.test(limpio)) return null;
    normal = limpio.replace(",", ".");
  } else if (tienePunto) {
    if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) normal = limpio.replaceAll(".", "");
    else if (!/^\d+\.\d{1,2}$/.test(limpio)) return null;
  }

  const valor = Number(normal);
  if (!Number.isFinite(valor) || valor <= 0) return null;
  return Math.round(valor * 100) / 100;
}

export function avisoTopeMonto(texto) {
  const valor = numeroMonto(texto);
  if (valor != null && valor > MONTO_MAX) return `El monto no puede superar ${formatPesos(MONTO_MAX)}.`;
  return "";
}

export function parseMonto(texto) {
  const valor = numeroMonto(texto);
  if (valor == null || valor > MONTO_MAX) return null;
  return valor;
}

export function mensajeMonto(texto) {
  const limpio = String(texto ?? "").trim();
  if (!limpio) return "El campo monto no puede quedar vacío.";
  const tope = avisoTopeMonto(limpio);
  if (tope) return tope;
  if (parseMonto(limpio) == null) return "El monto tiene que ser un número mayor a 0, sin el signo $.";
  return "";
}
