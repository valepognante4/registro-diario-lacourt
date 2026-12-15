const API = "http://127.0.0.1:3001";

async function request(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      signal,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("No hay conexión con la API en 127.0.0.1:3001.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "No se pudo completar la operación");
  }
  return data;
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
