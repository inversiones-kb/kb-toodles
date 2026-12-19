import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { BUSINESS_BRANCH_MAP } from "../types/businessBranch.types";
import type { OrderBody } from "../validations/purchase-order.validations";
import { branchesOf, cleanName, groupLines, sheetLines, supplierNote, supplierQty } from "./orders.utils";

/** The supplier's sheet as a PDF of our own: what is being ordered, no costs or prices. */
export function orderPdf(
  order: Pick<OrderBody, "ref" | "supplier" | "lines"> & { created_at: string },
  logo?: { data: string; width: number; height: number },
) {
  const doc = new jsPDF({ unit: "mm", format: "letter", compress: true });
  const margin = 12;
  const right = doc.internal.pageSize.getWidth() - margin;
  const lines = sheetLines(order.lines);
  const branches = branchesOf(lines);
  const date = order.created_at.slice(0, 10).split("-").reverse().join("/");

  const logoWidth = logo ? (15 * logo.width) / logo.height : 0;
  if (logo) doc.addImage(logo.data, "PNG", margin, 6, logoWidth, 15, undefined, "FAST");
  doc.setFont("helvetica", "bold").setFontSize(15).text(["Pedido", order.ref && `#${order.ref}`].filter(Boolean).join(" "), margin + (logo ? logoWidth + 3 : 0), 17);
  doc.setFont("helvetica", "normal").setFontSize(10).text([order.supplier, date].filter(Boolean).join(" · "), right, 17, { align: "right" });

  let y = 25;
  for (const { group, lines: rows } of groupLines(lines)) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, bottom: 14 },
      theme: "grid",
      styles: { fontSize: 9.5, cellPadding: 1.8, lineColor: 205, lineWidth: 0.2, textColor: 20 },
      headStyles: { fillColor: 228, textColor: 20, fontStyle: "bold", halign: "center" },
      alternateRowStyles: { fillColor: 243 },
      rowPageBreak: "avoid",
      // Only the number is bold: a cell has one style, so quantity cells are written by hand.
      willDrawCell: ({ section, column, cell }) => {
        if (section === "body" && column.index > 0) cell.text = [];
      },
      didDrawCell: ({ section, column, cell }) => {
        if (section !== "body" || column.index === 0) return;
        const [number, ...rest] = String(cell.raw).split(" ");
        // Numbers end on one vertical line and units start on the next, so a column can be read down.
        const axis = cell.x + 11;
        const y = cell.y + cell.height / 2;
        doc.setFontSize(9.5).setTextColor(20).setFont("helvetica", "bold").text(number, axis, y, { align: "right", baseline: "middle" });
        doc.setFont("helvetica", "normal").text(rest.join(" "), axis + 1.4, y, { baseline: "middle" });
      },
      head: [
        [{ content: group.toUpperCase(), colSpan: branches.length + 1, styles: { halign: "left", fillColor: 255 } }],
        ["Producto", ...branches.map((b) => BUSINESS_BRANCH_MAP[b].title)],
      ],
      body: rows.map((l) => {
        const note = supplierNote(l.note);
        return [cleanName(l.description) + (note ? ` (${note})` : ""), ...branches.map((b) => (l.qty[b] ? supplierQty(l.qty[b]!, l.unit, l.pieces_per_unit) : "—"))];
      }),
      columnStyles: Object.fromEntries(branches.map((_, i) => [i + 1, { cellWidth: 37, halign: "center" as const }])),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i).setFontSize(8).text(`Página ${i} de ${pages}`, right, doc.internal.pageSize.getHeight() - 7, { align: "right" });
  }
  return doc;
}
