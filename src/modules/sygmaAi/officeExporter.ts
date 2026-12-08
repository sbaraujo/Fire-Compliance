/**
 * Genuine OOXML Office Document Exporters (.docx and .xlsx) built client-side with JSZip.
 * All dynamic text is strictly XML-escaped and spreadsheet cells neutralize formula injection (=, +, -, @).
 */

import JSZip from 'jszip';

function xmlEscape(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function safeSpreadsheetString(raw: string): string {
  const s = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export interface DocxSection {
  heading: string;
  paragraphs?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

/**
 * Exports a real `.docx` Word document with styled cover header, headings, paragraphs, and tables.
 */
export async function generateDocxBlob(params: {
  title: string;
  subtitle: string;
  metadataLines: string[];
  disclaimer: string;
  sections: DocxSection[];
}): Promise<Blob> {
  const zip = new JSZip();

  const pXml = (text: string, opts?: { bold?: boolean; sizeHalfPt?: number; colorHex?: string; spaceAfter?: number }) => {
    const sz = opts?.sizeHalfPt ?? 20;
    const color = opts?.colorHex ?? '0A2540';
    const after = opts?.spaceAfter ?? 120;
    return `<w:p><w:pPr><w:spacing w:after="${after}"/></w:pPr><w:r><w:rPr>${
      opts?.bold ? '<w:b/>' : ''
    }<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(
      text
    )}</w:t></w:r></w:p>`;
  };

  const tableXml = (headers: string[], rows: string[][]) => {
    const borders =
      '<w:tblBorders>' +
      '<w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
      '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>' +
      '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
      '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
      '</w:tblBorders>';

    const headerCells = headers
      .map(
        (h) =>
          `<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="102B46"/></w:tcPr>${pXml(h, {
            bold: true,
            sizeHalfPt: 17,
            colorHex: 'FFFFFF',
            spaceAfter: 40,
          })}</w:tc>`
      )
      .join('');

    const bodyRows = rows
      .map((r, rIdx) => {
        const fill = rIdx % 2 === 1 ? 'F3F6F9' : 'FFFFFF';
        const cells = r
          .map(
            (cell) =>
              `<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr>${pXml(cell, {
                sizeHalfPt: 16,
                colorHex: '1E293B',
                spaceAfter: 30,
              })}</w:tc>`
          )
          .join('');
        return `<w:tr>${cells}</w:tr>`;
      })
      .join('');

    return `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${borders}</w:tblPr><w:tr>${headerCells}</w:tr>${bodyRows}</w:tbl>${pXml(
      '',
      { spaceAfter: 80 }
    )}`;
  };

  const bodyParts: string[] = [
    pXml('SYGMA AIS — ARTIFICIAL INTELLIGENCE SYSTEMS', { bold: true, sizeHalfPt: 18, colorHex: '1677A8', spaceAfter: 40 }),
    pXml('SYGMA FIRE COMPLIANCE AI · RELATÓRIO TÉCNICO', { bold: true, sizeHalfPt: 16, colorHex: '687786', spaceAfter: 160 }),
    pXml(params.title, { bold: true, sizeHalfPt: 34, colorHex: '102B46', spaceAfter: 80 }),
    pXml(params.subtitle, { sizeHalfPt: 22, colorHex: '475569', spaceAfter: 180 }),
    ...params.metadataLines.map((line) => pXml(line, { sizeHalfPt: 18, colorHex: '334155', spaceAfter: 60 })),
    pXml(params.disclaimer, { sizeHalfPt: 16, colorHex: '92400E', spaceAfter: 200 }),
  ];

  for (const sec of params.sections) {
    bodyParts.push(pXml(sec.heading, { bold: true, sizeHalfPt: 24, colorHex: '102B46', spaceAfter: 100 }));
    if (sec.paragraphs) {
      for (const para of sec.paragraphs) {
        bodyParts.push(pXml(para, { sizeHalfPt: 19, colorHex: '1E293B', spaceAfter: 80 }));
      }
    }
    if (sec.table && sec.table.rows.length > 0) {
      bodyParts.push(tableXml(sec.table.headers, sec.table.rows));
    }
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${bodyParts.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;

  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>'
  );
  zip.file('word/document.xml', documentXml);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

function colLetter(colIdx: number): string {
  let name = '';
  let n = colIdx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export interface XlsxSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

/**
 * Exports a real multi-sheet `.xlsx` Excel workbook with formula-injection protection.
 */
export async function generateXlsxBlob(sheets: XlsxSheetInput[]): Promise<Blob> {
  const zip = new JSZip();
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    safeName:
      s.name
        .replace(/[\\/*?:[\]]/g, '')
        .trim()
        .slice(0, 28) || `Planilha${idx + 1}`,
  }));

  const buildSheetXml = (sheet: XlsxSheetInput) => {
    const allRows: Array<Array<string | number>> = [sheet.headers, ...sheet.rows];
    const rowsXml = allRows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((cell, cIdx) => {
            const ref = `${colLetter(cIdx)}${rowNum}`;
            if (typeof cell === 'number' && Number.isFinite(cell) && rIdx > 0) {
              return `<c r="${ref}"><v>${cell}</v></c>`;
            }
            const text = safeSpreadsheetString(String(cell ?? ''));
            return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<sheetData>${rowsXml}</sheetData></worksheet>`
    );
  };

  const sheetEntries = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${xmlEscape(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  const wbRels = safeSheets
    .map(
      (_s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');

  const overrides = safeSheets
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      `${overrides}</Types>`
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'
  );
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${sheetEntries}</sheets></workbook>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`
  );

  safeSheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, buildSheetXml(s));
  });

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadBlobFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
