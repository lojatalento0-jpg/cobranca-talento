// Reads the HighSoft .xlsx reports in the browser (no library) and turns them into one load. No DOM, so node can test it.
const DIA = 86400000;
const cent = (v) => Math.round(v * 100) / 100;

async function abrirZip(buffer) {
  const v = new DataView(buffer), utf8 = (ini, tam) => new TextDecoder().decode(new Uint8Array(buffer, ini, tam)), itens = {};
  let i = buffer.byteLength - 22; // the file list is at the end of a zip
  while (i >= 0 && v.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0) throw new Error('not a zip file');
  for (let n = v.getUint16(i + 10, true), p = v.getUint32(i + 16, true); n > 0; n--) {
    const nome = v.getUint16(p + 28, true);
    itens[utf8(p + 46, nome)] = { comprimido: v.getUint16(p + 10, true) === 8, tam: v.getUint32(p + 20, true), local: v.getUint32(p + 42, true) };
    p += 46 + nome + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const ler = (nome) => {
    if (!itens[nome]) return '';
    const { comprimido, tam, local } = itens[nome], ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    return comprimido ? new Response(new Blob([new Uint8Array(buffer, ini, tam)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : utf8(ini, tam);
  };
  return { nomes: Object.keys(itens), ler };
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const semEntidade = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (_, d, h, n) => n ? ENT[n] : String.fromCodePoint(d || parseInt(h, 16)));
const textoDe = (xml) => semEntidade([...xml.matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));
// First sheet as rows of raw values: numbers (dates too, as Excel day numbers) or text.
export async function lerXlsx(buffer) {
  const { nomes, ler } = await abrirZip(buffer);
  const [planilha, textos] = await Promise.all([ler(nomes.find((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n))), ler('xl/sharedStrings.xml')]);
  const T = [...textos.matchAll(/<si\s*\/>|<si>(.*?)<\/si>/gs)].map((m) => textoDe(m[1] || ''));
  return [...planilha.matchAll(/<row\b[^>]*>(.*?)<\/row>/gs)].map(([, linha]) => {
    const r = [];
    for (const [, atributos, corpo = ''] of linha.matchAll(/<c\b([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      const letras = atributos.match(/ r="([A-Z]+)/)[1], tipo = atributos.match(/ t="(\w+)"/)?.[1], v = corpo.match(/<v>([^<]*)<\/v>/)?.[1];
      r[[...letras].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1] = tipo === 'inlineStr' ? textoDe(corpo) : v === undefined ? null : tipo === 's' ? T[v] : tipo === 'str' ? semEntidade(v) : Number(v);
    }
    return r;
  });
}

const norm = (s) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');
const somar = (iso, n) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
const dia = (v) => {
  if (typeof v === 'number') return v > 0 ? somar('1899-12-30', Math.floor(v)) : null;
  const m = String(v ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(\s+[\d:]+)?$/);
  return m && `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
};
const codigo = (v) => String(v ?? '').trim().replace(/\.0+$/, '');
const numero = (v) => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/R\$|\s/g, '');
  return Number(s.includes(',') ? s.replaceAll('.', '').replace(',', '.') : s) || 0; // pt-BR text; not a number = 0
};
// A title that cannot be read stops the load: skipped in silence, the debt would leave the list as if it had been paid.
const conferir = (r, lido) => { if (!lido && /^\d+$/.test(codigo(r.cod)) && codigo(r.num)) throw new Error(`Não consegui ler a data ou o valor do título ${codigo(r.num)}, do cliente ${codigo(r.cod)}. Tire o relatório de novo no HighSoft.`); };
const cartao = (t) => ['CD', 'CC', 'PIX'].includes(String(t ?? '').trim().toUpperCase()); // paid at once: not store credit

// Column = how its header starts, after norm().
const ABERTOS = { num: 'numtit', venc: 'vencimento', valor: 'vlraberto', nome: 'razaodocliente', cod: 'codcliente', tipo: 'codtipotit', atraso: 'diasatraso' };
const PAGOS = { num: 'numtitulo', venc: 'vencprorr', valor: 'valoraberto', mov: 'valormov', rec: 'datrecebimento', nome: 'nomecliente', cod: 'codcliente', tipo: 'codtipotitulo' };
const OPCIONAIS = { juros: 'valorjuros', multa: 'valormulta', desc: 'valordesc' }; // chosen by whoever set the report up: missing = 0
// Which report it is, by its headers (never by the file name). null = neither.
export function reconhecer(linhas) {
  const i = linhas.findIndex((r) => r.some((c) => norm(c).startsWith('codcliente'))), cab = Array.from(linhas[i] || [], norm);
  for (const [tipo, campos] of Object.entries({ abertos: ABERTOS, pagos: PAGOS })) {
    const pos = Object.entries({ ...campos, ...OPCIONAIS }).map(([k, ini]) => [k, cab.findIndex((h) => h.startsWith(ini))]);
    if (pos.every(([k, p]) => p >= 0 || k in OPCIONAIS)) return { tipo, linhas: linhas.slice(i + 1).map((r) => Object.fromEntries(pos.map(([k, p]) => [k, r[p]]))) };
  }
  return null;
}

// One load = one open report (its date is the date of the data) + any number of paid reports.
// shortcut: the open report has no 'Venc. Prorr.', so an extended title does not match its payment (5 of ~6,000 in Dec/2026); upgrade if HighSoft adds that column.
export function montar(abertos, pagos = []) {
  const clientes = {}, A = new Map(), P = new Map(), datas = {}, visto = new Map();
  const chave = (r) => { const c = [codigo(r.cod), codigo(r.num), dia(r.venc)]; return c.every(Boolean) && c.join('|'); };
  for (const r of abertos) {
    const k = chave(r), valor = numero(r.valor), atraso = numero(r.atraso);
    conferir(r, k && !Number.isNaN(valor)); if (!k) continue;
    if (atraso > 0) { const d = somar(dia(r.venc), atraso); datas[d] = (datas[d] || 0) + 1; }
    if (cartao(r.tipo) || !valor) continue;
    clientes[codigo(r.cod)] ||= String(r.nome ?? '').trim() || codigo(r.cod);
    A.set(k, cent((A.get(k) || 0) + valor)); // negative = return credit, kept as it is
  }
  pagos.forEach((linhas, i) => linhas.forEach((r) => {
    const k = chave(r), rec = dia(r.rec), valor = numero(r.valor), mov = numero(r.mov), linha = [k, rec, mov].join('|');
    const baixa = mov - numero(r.juros) - numero(r.multa) + numero(r.desc); // what comes off the balance (exact on 99.4% of 11,610 real titles); below zero = interest partly forgiven
    conferir(r, k && rec && !Number.isNaN(valor + baixa)); if (!k || !rec || cartao(r.tipo) || valor <= 0) return;
    if (!visto.has(linha)) visto.set(linha, i); else if (visto.get(linha) !== i) return; // reports with overlapping periods
    P.set(k, [...(P.get(k) || []), { rec, valor, mov: Math.max(mov, 0), baixa: Math.max(baixa, 0), nome: String(r.nome ?? '').trim() }]);
  }));
  const data = Object.keys(datas).sort((a, b) => datas[b] - datas[a])[0]; // due date + days late, on most lines
  const total = cent([...A.values()].reduce((s, v) => s + v, 0)), quitados = []; // same total as HighSoft's report without card and Pix
  for (const [k, ls] of P) {
    const antes = A.get(k);
    if (antes < 0) continue;
    if (antes) { // still in the open report, which knows every receipt up to then: take off the ones made later (same day: when the balance was already the one it shows)
      const saldo = cent(ls.filter((x) => x.rec > data || x.rec === data && x.valor <= antes + 0.01).reduce((s, x) => s - x.baixa, antes));
      if (saldo > 0.01) { A.set(k, saldo); continue; } // not paid, or paid in part
    }
    A.delete(k);
    const [cod, num, venc] = k.split('|'), valor = Math.max(...ls.map((x) => x.valor)); // largest balance seen, not the sum of the parts' balances
    clientes[cod] ||= ls.find((x) => x.nome)?.nome || cod;
    quitados.push([cod, num, venc, valor, ls.map((x) => x.rec).sort().at(-1), cent(ls.reduce((s, x) => s + x.mov, 0)) || valor]);
  }
  return {
    data, clientes, abertos: [...A].map(([k, v]) => [...k.split('|'), v]), pagos: quitados, total, pagosAte: quitados.map((x) => x[4]).sort().at(-1),
  };
}

export async function lerArquivos(arquivos) {
  const r = { abertos: [], pagos: [] };
  for (const f of arquivos) {
    const lido = await f.arrayBuffer().then(lerXlsx).then(reconhecer).catch((e) => { console.error(e); return null; });
    if (!lido) throw new Error(`"${f.name}" não é um dos dois relatórios do HighSoft, ou não está em Excel (.xlsx).`);
    r[lido.tipo].push(lido.linhas);
  }
  if (!r.abertos.length) throw new Error('Falta o relatório de contas em aberto. O de títulos pagos entra sempre junto com ele.');
  if (r.abertos.length > 1) throw new Error('Escolha só um relatório de contas em aberto, o mais novo.');
  const carga = montar(r.abertos[0], r.pagos);
  if (!carga.data) throw new Error('Não achei a data deste relatório. Tire de novo no HighSoft, sem filtro de cliente nem de data.');
  return carga;
}
