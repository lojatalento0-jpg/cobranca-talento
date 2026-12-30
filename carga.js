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
  const s = String(v ?? '').trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
  if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) return Number(s.replaceAll('.', '').replace(',', '.'));
  if (/^[+-]?\d+(?:[,.]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
  return NaN;
};
// A title that cannot be read stops the load: skipped in silence, the debt would leave the list as if it had been paid.
const conferir = (r, lido, campo) => {
  if (!lido && /^\d+$/.test(codigo(r.cod)) && codigo(r.num)) {
    throw new Error(`Não consegui ler ${campo} do título ${codigo(r.num)}, cliente ${codigo(r.cod)}, arquivo "${r.arquivo || 'relatório'}". Tire o relatório de novo no HighSoft.`);
  }
};
const cartao = (t) => ['CD', 'CC', 'PIX'].includes(String(t ?? '').trim().toUpperCase()); // paid at once: not store credit

// Column = how its header starts, after norm().
const ABERTOS = { num: 'numtit', venc: 'vencimento', valor: 'vlraberto', nome: 'razaodocliente', cod: 'codcliente', tipo: 'codtipotit', atraso: 'diasatraso' };
const PAGOS = { num: 'numtitulo', venc: 'vencprorr', valor: 'valoraberto', mov: 'valormov', rec: 'datrecebimento', nome: 'nomecliente', cod: 'codcliente', tipo: 'codtipotitulo' };
const AJUSTES = { juros: 'valorjuros', multa: 'valormulta', desc: 'valordesc' };
const ROTULOS = { juros: 'Valor Juros', multa: 'Valor Multa', desc: 'Valor Desc.' };
// Which report it is, by its headers (never by the file name). null = neither.
export function reconhecer(linhas) {
  const i = linhas.findIndex((r) => r.some((c) => norm(c).startsWith('codcliente'))), cab = Array.from(linhas[i] || [], norm);
  for (const [tipo, campos] of Object.entries({ abertos: ABERTOS, pagos: PAGOS })) {
    const pos = Object.entries({ ...campos, ...(tipo === 'pagos' ? AJUSTES : {}) }).map(([k, ini]) => [k, cab.findIndex((h) => h.startsWith(ini))]);
    if (pos.every(([k, p]) => p >= 0 || tipo === 'pagos' && k in AJUSTES)) return {
      tipo,
      faltando: tipo === 'pagos' ? pos.filter(([k, p]) => k in AJUSTES && p < 0).map(([k]) => ROTULOS[k]) : [],
      linhas: linhas.slice(i + 1).map((r) => Object.fromEntries(pos.map(([k, p]) => [k, r[p]]))),
    };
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
    conferir(r, k, 'o vencimento');
    conferir(r, Number.isFinite(valor), 'Vlr. Aberto');
    if (!k) continue;
    if (atraso > 0) { const d = somar(dia(r.venc), atraso); datas[d] = (datas[d] || 0) + 1; }
    if (cartao(r.tipo) || !valor) continue;
    clientes[codigo(r.cod)] ||= String(r.nome ?? '').trim() || codigo(r.cod);
    A.set(k, cent((A.get(k) || 0) + valor)); // negative = return credit, kept as it is
  }
  pagos.forEach((linhas, i) => linhas.forEach((r) => {
    if (cartao(r.tipo)) return;
    const k = chave(r), rec = dia(r.rec), valor = numero(r.valor), mov = numero(r.mov);
    const ajuste = (v) => v == null || String(v).trim() === '' ? 0 : numero(v);
    const juros = ajuste(r.juros), multa = ajuste(r.multa), desc = ajuste(r.desc);
    conferir(r, k, 'o vencimento');
    conferir(r, rec, 'Dat. Recebimento');
    conferir(r, Number.isFinite(valor), 'Valor Aberto');
    conferir(r, Number.isFinite(mov), 'Valor Mov.');
    conferir(r, Number.isFinite(juros), 'Valor Juros');
    conferir(r, Number.isFinite(multa), 'Valor Multa');
    conferir(r, Number.isFinite(desc), 'Valor Desc.');
    if (!k || !rec || valor <= 0) return;
    const linha = [k, rec, mov].join('|');
    const baixa = mov - juros - multa + desc; // what comes off the balance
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
  const r = { abertos: [], pagos: [] }, faltando = [];
  for (const f of arquivos) {
    const lido = await f.arrayBuffer().then(lerXlsx).then(reconhecer).catch((e) => { console.error(e); return null; });
    if (!lido) throw new Error(`"${f.name}" não é um dos dois relatórios do HighSoft, ou não está em Excel (.xlsx).`);
    if (lido.faltando.length) faltando.push(`"${f.name}": ${lido.faltando.join(', ')}`);
    r[lido.tipo].push(lido.linhas.map((linha) => ({ ...linha, arquivo: f.name })));
  }
  if (faltando.length) throw new Error(`Faltam colunas no relatório de títulos pagos (${faltando.join('; ')}). Exporte novamente com essas colunas. Nada foi salvo.`);
  if (!r.abertos.length) throw new Error('Falta o relatório de contas em aberto. O de títulos pagos entra sempre junto com ele.');
  if (r.abertos.length > 1) throw new Error('Escolha só um relatório de contas em aberto, o mais novo.');
  const carga = montar(r.abertos[0], r.pagos);
  // The date comes from the late titles. A report without any was filtered: accepted, it would take every other debt off the list.
  if (!carga.data) throw new Error('Este relatório não tem nenhuma notinha vencida, então saiu do HighSoft com filtro. O app precisa de todas as contas em aberto e separa sozinho as que vencem hoje. Tire de novo sem filtro de data nem de cliente. Nada foi salvo.');
  return carga;
}

// ---- Birthday report: HighSoft screen "Consulta Clientes Aniversariantes", saved as RTF. Fixed-width columns, header repeated on every page. ----
const COLUNAS = ['Codigo', 'Razao Social', 'Endereco', 'Telefone', 'Cidade', 'Data Nascto'];
const cp1252 = new TextDecoder('windows-1252');
export function lerAniversarios(buffer, arquivo) {
  const rtf = cp1252.decode(buffer), pessoas = []; let pos = null, semData = 0;
  if (!rtf.startsWith('{\\rtf') || !rtf.includes('Relatorio de Clientes Aniversariantes')) throw new Error(`"${arquivo}" não é o relatório de aniversariantes do HighSoft em RTF. Nada foi salvo.`);
  const linhas = rtf.split(/\\par\r?\n/).map((l) => l.replace(/\\'([\da-f]{2})/gi, (_, h) => cp1252.decode(Uint8Array.of(parseInt(h, 16)))).replace(/\\([\\{}])/g, '$1')); // one character each, so the columns stay in place
  for (const l of linhas) {
    if (l.startsWith('Codigo')) {
      pos = COLUNAS.map((c) => l.indexOf(c));
      if (pos.some((p, i) => p < 0 || i && p <= pos[i - 1])) throw new Error(`"${arquivo}" veio com colunas diferentes do esperado. Nada foi salvo.`);
      continue;
    }
    if (!pos) continue;
    const [cod, nome, , telefone, , nasc] = pos.map((p, i) => l.slice(p, pos[i + 1]).trim());
    if (!/^\d+$/.test(cod)) { if (/^\d\d\/\d\d\/\d{4}$/.test(nasc)) throw new Error(`Não consegui ler o código de um cliente em "${arquivo}". Nada foi salvo.`); continue; }
    if (!/\d/.test(nasc)) { semData++; continue; } // HighSoft lists every client without a birth date, whatever the period
    const m = nasc.match(/^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/\d{4}$/);
    if (!m) throw new Error(`Não consegui ler a data de nascimento do cliente ${cod} em "${arquivo}". Confira o cadastro no HighSoft. Nada foi salvo.`);
    pessoas.push([cod, nome || cod, telefone, `${m[2]}-${m[1]}`]);
  }
  if (!pessoas.length) throw new Error(`"${arquivo}" não tem nenhum cliente com data de nascimento. Confira o mês e os dias escolhidos no HighSoft. Nada foi salvo.`);
  return { pessoas, semData };
}

// ---- List of "Fechar valor": .xlsx with the columns code, description, quantity and sale price, in any order. ----
const LISTA = { cod: 'codproduto', nome: 'descricao', qtd: 'quantidade', preco: 'preco' };
export async function lerListaValor(buffer, arquivo) {
  const linhas = await lerXlsx(buffer).catch(() => { throw new Error(`"${arquivo}" não abriu. Escolha a lista em Excel (.xlsx). Nada foi salvo.`); });
  const cab = linhas.findIndex((l) => Object.values(LISTA).every((c) => [...l].some((h) => norm(h).startsWith(c))));
  if (cab < 0) throw new Error(`"${arquivo}" precisa ter as colunas Cód. Produto, Descrição, Quantidade e Preço. Nada foi salvo.`);
  const col = Object.fromEntries(Object.entries(LISTA).map(([k, c]) => [k, [...linhas[cab]].findIndex((h) => norm(h).startsWith(c))]));
  const m = new Map(); let fora = 0;
  for (const l of linhas.slice(cab + 1)) {
    const cod = codigo(l[col.cod]); if (!cod) continue;
    const qtd = numero(l[col.qtd]), preco = cent(numero(l[col.preco]));
    if (qtd >= 1 && preco > 0) m.set(cod, [cod, String(l[col.nome] ?? '').trim() || 'Sem descrição', qtd, preco]); else fora++; // the search only uses whole units with a price
  }
  if (!m.size) throw new Error(`"${arquivo}" não tem nenhum produto com quantidade e preço. Nada foi salvo.`);
  return { itens: [...m.values()], fora };
}
