import { crc32 } from "node:zlib";
import type { CommercialPage as Preview } from "../application/commerce.js";

type Row = {
  lines: string[];
  size: number;
  height: number;
  offset: number;
  bold: boolean;
  color: string;
  space: number;
  label: string;
  title: boolean;
};
const ink = "223045";
function wrap(text: string, size: number, width: number) {
  const lines: string[] = [];
  let line = "",
    used = 0;
  for (const word of text.split(" ").filter(Boolean)) {
    const wordWidth = Array.from(word).reduce(
      (sum, char) =>
        sum +
        (/[MWÀ-ÿ]/.test(char)
          ? 1
          : /[A-Z%&]/.test(char)
            ? 0.81
            : /[ilj.,!']/i.test(char)
              ? 0.34
              : /[mw]/.test(char)
                ? 0.91
                : 0.64) *
          size,
      0,
    );
    if (wordWidth > width) throw Error("Unbreakable content");
    if (used + wordWidth > width) {
      lines.push(line);
      line = "";
      used = 0;
    }
    line += (line ? " " : "") + word;
    used += wordWidth + size * 0.32;
  }
  if (line) lines.push(line);
  return lines;
}
function layout(d: Preview) {
  const pages: Row[][] = [];
  let y = 0;
  function row(
    text: string,
    size = 11,
    color = ink,
    bold = false,
    space = 5,
    label = "",
    title = false,
  ): Row {
    const offset = label ? 115 : 0;
    const lines = wrap(text, size, 490 - offset);
    return {
      lines,
      size,
      height: size + 5,
      offset,
      bold,
      color,
      space,
      label,
      title,
    };
  }
  function put(r: Row) {
    pages.at(-1)!.push(r);
    y += r.lines.length * r.height + r.space;
  }
  function page() {
    pages.push([]);
    y = 0;
    const supplier = [d.mark, d.supplier].filter(Boolean).join("   /   ");
    put(row(supplier || "Scope proposal", 12, d.color, true, 4));
    put(
      row(
        (d.commercial
          ? "COMMERCIAL PROPOSAL    /    REVISION "
          : "UNPRICED DRAFT    /    REVISION ") +
          d.revision +
          "    /    PAGE " +
          pages.length,
        9,
        "46596B",
        true,
        17,
      ),
    );
  }
  function group(rows: Row[]) {
    const height = rows.reduce(
      (n, r) => n + r.space + r.height * r.lines.length,
      0,
    );
    if (y + height > 705 && pages.at(-1)!.length > 2) page();
    for (const r of rows) {
      if (y + r.space + r.height * r.lines.length > 705) page();
      put(r);
    }
  }
  const detail = (label: string, value: string) =>
    row(value, 11, ink, false, 7, label);
  const heading = (value: string) => row(value, 15, d.color, true, 9);
  page();
  group([
    row(d.title, 24, "000000", true, 9, "", true),
    row("Prepared for " + d.recipient, 12, ink, true, 14),
    row(d.outcome, 13, ink, false, 16),
  ]);
  group([
    heading("01    Product discovery"),
    detail("Users", d.user),
    detail("Goal", d.job),
    detail("Friction", d.friction),
    detail("Current approach", d.alternative),
  ]);
  group([
    heading("02    Success criteria"),
    detail("Measure", d.metric),
    detail("Guardrail", d.guardrail),
    detail("Accessibility", d.accessibility),
    detail("Constraints", d.constraints),
  ]);
  group([
    heading("03    Proposed approach"),
    row(d.approach, 11, ink, false, 14),
    row(
      d.commercial
        ? "Only the listed selections enter the one-time total. Recurring and third-party charges remain separate."
        : "This scope is open for review. Pricing and delivery dates remain undecided. This draft makes no commitment.",
      11,
      ink,
      true,
      10,
    ),
  ]);
  page();
  for (const [index, p] of d.phases.entries()) {
    group([
      heading(
        "Phase " +
          (index + 1) +
          "    /    " +
          (p.optional ? "Optional" : "Included"),
      ),
      row(p.name, 13, ink, true, 8),
      detail("Deliverable", p.deliverable),
      detail("Acceptance", p.acceptance),
      detail("Dependency", p.dependency),
      detail("Owner", p.owner),
      row(" ", 5, ink, false, 3),
    ]);
  }
  if (d.commercial) {
    page();
    group([heading("Commercial terms"), ...d.commercial.map((x) => row(x))]);
  }
  group([heading("Outside scope"), ...d.exclusions.map((item) => row(item))]);
  if (d.open.length)
    group([heading("Open decisions"), ...d.open.map((item) => row(item))]);
  group([heading("Next step"), row(d.next)]);
  return pages;
}
const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function word(pages: Row[][]) {
  const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  function paragraph(r: Row, lines: string[], pageBreak = false) {
    const style = r.title ? '<w:pStyle w:val="Title"/>' : "";
    const runs = lines
      .map((s) => '<w:t xml:space="preserve">' + xml(s) + "</w:t>")
      .join("<w:br/>");
    return (
      "<w:p><w:pPr>" +
      style +
      (pageBreak ? "<w:pageBreakBefore/>" : "") +
      '<w:spacing w:before="0" w:after="' +
      r.space * 20 +
      '" w:line="' +
      r.height * 20 +
      '" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>' +
      (r.bold ? "<w:b/>" : "") +
      '<w:color w:val="' +
      r.color +
      '"/><w:sz w:val="' +
      r.size * 2 +
      '"/></w:rPr>' +
      runs +
      "</w:r></w:p>"
    );
  }
  function table(r: Row) {
    const cell = (width: number, body: string) =>
      '<w:tc><w:tcPr><w:tcW w:w="' +
      width +
      '" w:type="dxa"/></w:tcPr>' +
      body +
      "</w:tc>";
    return (
      '<w:tbl><w:tblPr><w:tblW w:w="9920" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="2300"/><w:gridCol w:w="7620"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>' +
      cell(
        2300,
        paragraph({ ...r, size: 10, color: "46596B", bold: true }, [r.label]),
      ) +
      cell(7620, paragraph(r, r.lines)) +
      "</w:tr></w:tbl>"
    );
  }
  const content = pages
    .map((rows, i) =>
      rows
        .map((r, j) =>
          r.label ? table(r) : paragraph(r, r.lines, i > 0 && j === 0),
        )
        .join(""),
    )
    .join("");
  const rel =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
  function relationship(kind: string, path: string) {
    return (
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
      rel +
      kind +
      '" Target="' +
      path +
      '"/></Relationships>'
    );
  }
  return zip({
    "[Content_Types].xml":
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": relationship("officeDocument", "word/document.xml"),
    "word/_rels/document.xml.rels": relationship("styles", "styles.xml"),
    "word/styles.xml":
      '<w:styles xmlns:w="' +
      ns +
      '"><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style></w:styles>',
    "word/document.xml":
      '<w:document xmlns:w="' +
      ns +
      '"><w:body>' +
      content +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1040" w:bottom="1000" w:left="1000" w:right="960" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>',
  });
}
// Fixed set of UTF-8 XML parts with stored ZIP entries and a constant DOS date.
function zip(parts: Record<string, string>) {
  const files: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(parts)) {
    const name = Buffer.from(path),
      data = Buffer.from(text);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(33, 12);
    h.writeUInt32LE(crc32(data), 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    h.copy(c, 6, 4, 30);
    c.writeUInt32LE(offset, 42);
    files.push(h, name, data);
    directory.push(c, name);
    offset += h.length + name.length + data.length;
  }
  const end = Buffer.alloc(22),
    index = Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, index, end]);
}
function pdf(pages: Row[][]) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  const refs: string[] = [];
  function draw(
    s: string,
    x: number,
    y: number,
    size: number,
    color: string,
    bold: boolean,
  ) {
    const rgb = [0, 2, 4]
      .map((i) => (parseInt(color.slice(i, i + 2), 16) / 255).toFixed(4))
      .join(" ");
    const escaped = s.replace(/[()\\]/g, (char) => "\\" + char);
    return (
      "BT /F" +
      (bold ? 2 : 1) +
      " " +
      size +
      " Tf " +
      rgb +
      " rg " +
      x +
      " " +
      y +
      " Td (" +
      escaped +
      ") Tj ET\n"
    );
  }
  for (const page of pages) {
    let stream = "",
      y = 790;
    for (const r of page) {
      if (r.label) stream += draw(r.label, 50, y - r.size, 10, "46596B", true);
      for (const line of r.lines) {
        stream += draw(
          line,
          50 + r.offset,
          y - r.size,
          r.size,
          r.color,
          r.bold,
        );
        y -= r.height;
      }
      y -= r.space;
    }
    refs.push(objects.length + 1 + " 0 R");
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " +
        (objects.length + 2) +
        " 0 R >>",
    );
    objects.push(
      "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
    );
  }
  objects[1] =
    "<< /Type /Pages /Kids [" +
    refs.join(" ") +
    "] /Count " +
    refs.length +
    " >>";
  let out = "%PDF-1.4\n",
    xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (const [i, body] of objects.entries()) {
    xref += String(out.length).padStart(10, "0") + " 00000 n \n";
    out += i + 1 + " 0 obj\n" + body + "\nendobj\n";
  }
  return Buffer.from(
    out +
      xref +
      "trailer\n<< /Size " +
      (objects.length + 1) +
      " /Root 1 0 R >>\nstartxref\n" +
      out.length +
      "\n%%EOF\n",
    "latin1",
  );
}
export function documents(value: Preview) {
  const pages = layout(value);
  return { docx: word(pages), pdf: pdf(pages) };
}
