const COLUMNAS = [
  "Fecha",
  "Hora",
  "Tipo",
  "Categoría",
  "Detalle",
  "Cliente / Vehículo",
  "Medio de pago",
  "Entrada",
  "Salida",
  "Estado",
];

function valor(movimiento, columna) {
  if (columna === "Fecha") return movimiento.fecha;
  if (columna === "Hora") return movimiento.hora;
  if (columna === "Tipo") return movimiento.tipo;
  if (columna === "Categoría") return movimiento.categoria;
  if (columna === "Detalle") return movimiento.detalle;
  if (columna === "Cliente / Vehículo") return movimiento.cliente_vehiculo;
  if (columna === "Medio de pago") return movimiento.medio_pago;
  if (columna === "Entrada") return movimiento.tipo === "ENTRADA" ? movimiento.monto : "";
  if (columna === "Salida") return movimiento.tipo === "SALIDA" ? movimiento.monto : "";
  return "Completado";
}

function descargar(nombre, contenido, tipo) {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(url);
}

function escaparCsv(valorCelda) {
  const texto = String(valorCelda ?? "");
  if (/[;"\n]/.test(texto)) return `"${texto.replaceAll('"', '""')}"`;
  return texto;
}

export function exportarCsv(fecha, movimientos) {
  const lineas = [
    COLUMNAS.join(";"),
    ...movimientos.map((movimiento) => COLUMNAS.map((columna) => escaparCsv(valor(movimiento, columna))).join(";")),
  ];
  descargar(`lacourt-caja-${fecha}.csv`, `\uFEFF${lineas.join("\r\n")}`, "text/csv;charset=utf-8");
}

function xml(texto) {
  return String(texto ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function celda(valorCelda) {
  if (typeof valorCelda === "number") {
    return `<Cell><Data ss:Type="Number">${valorCelda}</Data></Cell>`;
  }
  return `<Cell><Data ss:Type="String">${xml(valorCelda)}</Data></Cell>`;
}

export function exportarExcel(fecha, movimientos) {
  const filas = [
    `<Row>${COLUMNAS.map((columna) => celda(columna)).join("")}</Row>`,
    ...movimientos.map(
      (movimiento) => `<Row>${COLUMNAS.map((columna) => celda(valor(movimiento, columna))).join("")}</Row>`,
    ),
  ];
  const libro = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Caja">
<Table>
${filas.join("\n")}
</Table>
</Worksheet>
</Workbook>`;
  descargar(`lacourt-caja-${fecha}.xls`, libro, "application/vnd.ms-excel");
}
