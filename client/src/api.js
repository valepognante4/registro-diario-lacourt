const API = "";

let alPerderSesion = () => {};

export function alCerrarSesion(aviso) {
  alPerderSesion = aviso;
}

async function request(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      signal,
      credentials: "same-origin",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("No hay conexión con el servidor de la caja.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/sesion") alPerderSesion();
    throw new Error(data.error || "No se pudo completar la operación");
  }
  return data;
}

export async function obtenerSesion(signal) {
  try {
    await request("/api/sesion", { signal });
    return true;
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return false;
  }
}

export function ingresar(clave) {
  return request("/api/sesion", { method: "POST", body: { clave } });
}

export function cerrarSesion() {
  return request("/api/sesion", { method: "DELETE" });
}

export function obtenerCatalogo(signal) {
  return request("/api/catalogo", { signal });
}

export function obtenerDia(fecha, signal) {
  return request(`/api/movimientos?fecha=${encodeURIComponent(fecha)}`, { signal });
}

function conFechaElegida(movimiento) {
  const fecha = String(movimiento.fecha ?? "").trim();
  return { ...movimiento, fecha: fecha.slice(0, 10) };
}

export function crearMovimiento(movimiento) {
  return request("/api/movimientos", { method: "POST", body: conFechaElegida(movimiento) });
}

export function actualizarMovimiento(id, movimiento) {
  return request(`/api/movimientos/${id}`, { method: "PUT", body: conFechaElegida(movimiento) });
}

export function eliminarMovimiento(id) {
  return request(`/api/movimientos/${id}`, { method: "DELETE" });
}
