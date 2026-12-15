import { TIPOS } from "./constants.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function redondearMonto(value) {
  return Math.round(Number(value) * 100) / 100;
}

export function fechaHoy() {
  const now = new Date();
  const mes = String(now.getMonth() + 1).padStart(2, "0");
  const dia = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mes}-${dia}`;
}

function esFechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [anio, mes, dia] = fecha.split("-").map(Number);
  const date = new Date(anio, mes - 1, dia);
  return date.getFullYear() === anio && date.getMonth() === mes - 1 && date.getDate() === dia;
}

export function parseRango(searchParams) {
  const fecha = searchParams.get("fecha");
  const desde = searchParams.get("desde");
  const hasta = searchParams.get("hasta");

  if (fecha && (desde || hasta)) {
    throw new HttpError(400, "Usá fecha o el rango desde/hasta, no ambos");
  }

  if (fecha != null) {
    if (!esFechaValida(fecha)) {
      throw new HttpError(400, "La fecha debe tener formato YYYY-MM-DD");
    }
    return { desde: fecha, hasta: fecha };
  }

  if (desde == null && hasta == null) {
    const hoy = fechaHoy();
    return { desde: hoy, hasta: hoy };
  }

  if (desde == null || hasta == null) {
    throw new HttpError(400, "El rango necesita desde y hasta (YYYY-MM-DD)");
  }

  if (!esFechaValida(desde) || !esFechaValida(hasta)) {
    throw new HttpError(400, "Las fechas del rango deben tener formato YYYY-MM-DD");
  }

  if (desde > hasta) {
    throw new HttpError(400, "desde no puede ser posterior a hasta");
  }

  return { desde, hasta };
}

function texto(value, { campo, max, requerido }) {
  if (value == null) {
    if (requerido) throw new HttpError(400, `${campo} es obligatorio`);
    return "";
  }
  if (typeof value !== "string") {
    throw new HttpError(400, `${campo} debe ser texto`);
  }
  const limpio = value.trim();
  if (requerido && limpio.length === 0) {
    throw new HttpError(400, `${campo} es obligatorio`);
  }
  if (limpio.length > max) {
    throw new HttpError(400, `${campo} supera los ${max} caracteres`);
  }
  return limpio;
}

function normalizarHora(value) {
  const hora = texto(value, { campo: "La hora", max: 8, requerido: true });
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(hora);
  if (!match) {
    throw new HttpError(400, "La hora debe tener formato HH:MM");
  }
  const horas = Number(match[1]);
  const minutos = Number(match[2]);
  if (horas > 23 || minutos > 59) {
    throw new HttpError(400, "La hora no es válida");
  }
  return `${match[1]}:${match[2]}`;
}

const TEXTO_NO_PERMITIDO = /[^0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ \-/.(),]/g;

function sanitizarTextoLibre(value, { campo, max, requerido }) {
  if (value == null || value === "") {
    if (requerido) throw new HttpError(400, `${campo} es obligatorio`);
    return "";
  }
  if (typeof value !== "string") {
    throw new HttpError(400, `${campo} debe ser texto`);
  }
  const limpio = value.replace(TEXTO_NO_PERMITIDO, "").replace(/\s+/g, " ").trim();
  if (requerido && limpio.length === 0) {
    throw new HttpError(400, `${campo} es obligatorio`);
  }
  if (limpio.length > max) {
    throw new HttpError(400, `${campo} supera los ${max} caracteres`);
  }
  return limpio;
}

function montoDesdeTexto(limpio) {
  if (!/^[\d.,]+$/.test(limpio)) {
    throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
  }

  let normal = limpio;
  const tieneComa = limpio.includes(",");
  const tienePunto = limpio.includes(".");

  if (tieneComa && tienePunto) {
    if (!/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio)) {
      throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
    }
    normal = limpio.replaceAll(".", "").replace(",", ".");
  } else if (tieneComa) {
    if (!/^\d+(,\d{1,2})?$/.test(limpio)) {
      throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
    }
    normal = limpio.replace(",", ".");
  } else if (tienePunto) {
    if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) normal = limpio.replaceAll(".", "");
    else if (!/^\d+\.\d{1,2}$/.test(limpio)) {
      throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
    }
  }

  return normalizarMonto(Number(normal));
}

function normalizarMonto(value) {
  if (typeof value === "string") {
    return montoDesdeTexto(value.trim().replace(/\s/g, ""));
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
  }

  return redondearMonto(value);
}

export function normalizarMovimiento(body) {
  if (body == null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "El cuerpo debe ser un objeto JSON");
  }

  const fechaIngresada = texto(body.fecha, { campo: "La fecha", max: 10, requerido: true });
  const fechaElegida = /^(\d{4}-\d{2}-\d{2})$/.exec(fechaIngresada);
  if (!fechaElegida || !esFechaValida(fechaElegida[1])) {
    throw new HttpError(400, "La fecha debe tener formato YYYY-MM-DD");
  }
  const fecha = fechaElegida[1];

  const tipo = texto(body.tipo, { campo: "El tipo", max: 10, requerido: true }).toUpperCase();
  if (!TIPOS.includes(tipo)) {
    throw new HttpError(400, "El tipo debe ser ENTRADA o SALIDA");
  }

  return {
    fecha,
    hora: normalizarHora(body.hora),
    tipo,
    categoria: texto(body.categoria, { campo: "La categoría", max: 80, requerido: true }),
    detalle: sanitizarTextoLibre(body.detalle, { campo: "El detalle", max: 500, requerido: false }),
    cliente_vehiculo: sanitizarTextoLibre(body.cliente_vehiculo, {
      campo: "El cliente o vehículo",
      max: 200,
      requerido: false,
    }),
    medio_pago: texto(body.medio_pago, { campo: "El medio de pago", max: 40, requerido: true }),
    monto: normalizarMonto(body.monto),
  };
}

export function resumir(movimientos) {
  let totalEntradas = 0;
  let totalSalidas = 0;

  for (const movimiento of movimientos) {
    if (movimiento.tipo === "ENTRADA") totalEntradas += movimiento.monto;
    else totalSalidas += movimiento.monto;
  }

  totalEntradas = redondearMonto(totalEntradas);
  totalSalidas = redondearMonto(totalSalidas);

  return {
    totalEntradas,
    totalSalidas,
    balanceNeto: redondearMonto(totalEntradas - totalSalidas),
    cantidad: movimientos.length,
  };
}
