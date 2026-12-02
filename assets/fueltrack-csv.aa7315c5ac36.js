/* Standalone semicolon CSV serializer and download for the static reader. */
(function (global) {
  "use strict";
  function csvText(rows) {
    const cell = value => {
      if (value == null) return '""';
      if (typeof value === 'number') return Number.isFinite(value) ? `"${String(value).replace('.', ',')}"` : '""';
      let text = String(value);
      if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    return '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  function downloadCsv(rows, filename) {
    const url = URL.createObjectURL(new Blob([csvText(rows)], {type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const api = {csvText, downloadCsv};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.FuelTrackCsv = api;
})(typeof window === "undefined" ? globalThis : window);
