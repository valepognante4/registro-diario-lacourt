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

const ANIO_MIN = 2020;
const ANIO_MAX = 2030;

function exigirFecha(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    throw new HttpError(400, "La fecha no es válida. Usá un día entre 2020 y 2030.");
  }
  const [anio, mes, dia] = fecha.split("-").map(Number);
  if (anio < ANIO_MIN || anio > ANIO_MAX) {
    throw new HttpError(400, "El año tiene que estar entre 2020 y 2030.");
  }
  const date = new Date(anio, mes - 1, dia);
  const real = date.getFullYear() === anio && date.getMonth() === mes - 1 && date.getDate() === dia;
  if (!real) {
    throw new HttpError(400, "La fecha no es válida. Usá un día entre 2020 y 2030.");
  }
  return fecha;
}

export function parseRango(searchParams) {
  const fecha = searchParams.get("fecha");
  const desde = searchParams.get("desde");
  const hasta = searchParams.get("hasta");

  if (fecha && (desde || hasta)) {
    throw new HttpError(400, "Usá fecha o el rango desde/hasta, no ambos");
  }

  if (fecha != null) {
    exigirFecha(fecha);
    return { desde: fecha, hasta: fecha };
  }

  if (desde == null && hasta == null) {
    const hoy = fechaHoy();
    return { desde: hoy, hasta: hoy };
  }

  if (desde == null || hasta == null) {
    throw new HttpError(400, "El rango necesita desde y hasta (YYYY-MM-DD)");
  }

  exigirFecha(desde);
  exigirFecha(hasta);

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

const MONTO_MAX = 999_999_999.99;
const MENSAJE_TOPE = "El monto no puede superar $999.999.999,99.";

function exigirTope(value) {
  const monto = redondearMonto(value);
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
  }
  if (monto > MONTO_MAX) throw new HttpError(400, MENSAJE_TOPE);
  return monto;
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

  const entera = normal.split(".")[0].replace(/^0+(?=\d)/, "");
  if (entera.length > 9) throw new HttpError(400, MENSAJE_TOPE);
  return exigirTope(Number(normal));
}

function normalizarMonto(value) {
  if (typeof value === "string") {
    return montoDesdeTexto(value.trim().replace(/\s/g, ""));
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new HttpError(400, "El monto debe ser un número mayor a 0, sin letras ni símbolos");
  }

  return exigirTope(value);
}

export function normalizarMovimiento(body) {
  if (body == null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "El cuerpo debe ser un objeto JSON");
  }

  const fechaIngresada = texto(body.fecha, { campo: "La fecha", max: 10, requerido: true });
  const fecha = exigirFecha(fechaIngresada);

  const tipo = texto(body.tipo, { campo: "El tipo", max: 10, requerido: true }).toUpperCase();
  if (!TIPOS.includes(tipo)) {
    throw new HttpError(400, "El tipo debe ser ENTRADA o SALIDA");
  }

  const detalle = sanitizarTextoLibre(body.detalle, { campo: "El detalle", max: 500, requerido: false });
  const cliente = sanitizarTextoLibre(body.cliente_vehiculo, {
    campo: "El cliente o vehículo",
    max: 200,
    requerido: false,
  });
  if (!detalle && !cliente) {
    throw new HttpError(400, "Completá el detalle o el cliente / vehículo.");
  }

  return {
    fecha,
    hora: normalizarHora(body.hora),
    tipo,
    categoria: texto(body.categoria, { campo: "La categoría", max: 80, requerido: true }),
    detalle,
    cliente_vehiculo: cliente,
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
