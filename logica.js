// Pure rules: bands, payer profile, client reaction. No DOM, so it can be tested in node.
export const FAIXAS = {
  adiantado: { rotulo: 'Adiantado', cor: 'verde' },
  no_dia: { rotulo: 'No dia', cor: 'azul' },
  ate7: { rotulo: 'Até 7 dias', cor: 'amarelo' },
  de8a30: { rotulo: '8 a 30 dias', cor: 'laranja' },
  mais30: { rotulo: 'Mais de 30 dias', cor: 'vermelho' },
};
const DIA = 86400000;
export const dias = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DIA); // a - b, ISO dates
const cent = (v) => Math.round(v * 100) / 100 + 0; // + 0: no "-0", which prints as -R$ 0,00
const aberto = (t) => !t.pago_em && !t.saiu_em; // saiu_em: left HighSoft's open report, receipt not loaded yet
// One pass per client instead of scanning every title for every client (1.5k clients x 10k titles).
export const agrupar = (lista) => { const m = new Map(); lista.forEach((x) => { if (!m.has(x.cliente)) m.set(x.cliente, []); m.get(x.cliente).push(x); }); return m; };
export const faixaDe = (d) => d < 0 ? 'adiantado' : d === 0 ? 'no_dia' : d <= 7 ? 'ate7' : d <= 30 ? 'de8a30' : 'mais30';
// Lower median: always a real delay (no rounding of .5, no -0); same as percentile_disc(0.5) in SQL.
const mediana = (v) => [...v].sort((x, y) => x - y)[(v.length - 1) >> 1];
const maisRecente = (a, b) => Date.parse(b.quando) - Date.parse(a.quando); // timestamps may carry different offsets
export const JANELA = 90; // "Atrasadas" only lists debts up to 90 days late (user, 2026-12-19); older ones are "dívidas antigas"
export const PAUSA = 3; // days off the list after a contact
const ESCRITORIO = 1825; // 5 years late: the owner sends it to the law office (billing sheet, 2026-11-24)
export const FORA = /\(ADV|FALEC|MEMOR/i; // marks in the HighSoft name: with the law office, or deceased (same rule as the billing sheet)

// How the client usually pays: median delay of received titles. null = no history yet.
export function perfil(titulos) {
  const atrasos = titulos.filter((t) => t.pago_em).map((t) => dias(t.pago_em, t.vencimento));
  if (!atrasos.length) return null;
  const m = mediana(atrasos);
  return { faixa: faixaDe(m), mediana: m, n: atrasos.length };
}
// Where the client stands today, with the billing sheet's math: titles due until today (or the next due date, when none is),
// 1% a month simple interest by the day from the 2nd day late. Return credits (negative titles) pay the oldest debts first.
export function situacao(titulos, hoje) {
  const abertos = titulos.filter(aberto).sort((a, b) => dias(a.vencimento, b.vencimento)), dividas = abertos.filter((t) => t.valor > 0);
  const soma = (l) => l.reduce((x, t) => x + t.valor, 0), ate = dividas[0]?.vencimento > hoje ? dividas[0].vencimento : hoje;
  const credito = -soma(abertos.filter((t) => t.valor < 0 && t.vencimento <= ate));
  const s = { aberto: cent(soma(abertos)), qtd: dividas.length, desde: null, atrasoJanela: 0, cobrar: 0, venceHoje: 0, juros: 0, credito, aVencer: cent(soma(abertos.filter((t) => t.vencimento > ate))) };
  let resto = credito; const faltam = []; // [due date, days late, amount]
  dividas.filter((t) => t.vencimento <= ate).forEach((t) => {
    const d = dias(hoje, t.vencimento), juros = d > 1 ? t.valor * 0.01 / 30 * d : 0, falta = t.valor + juros - resto;
    s.juros += juros; resto = Math.max(0, -falta);
    if (falta < 0.005) return; // covered by the credit
    if (!d) s.venceHoje += falta;
    s.cobrar += falta; faltam.push([t.vencimento, d, falta]);
  });
  // Cents left on an old title are charged, but do not make the client late, unless cents are all there is.
  const grandes = faltam.filter(([, , v]) => v >= 1), base = grandes.length ? grandes : faltam;
  s.desde = base[0]?.[0] ?? null;
  s.atrasoJanela = Math.max(0, ...base.map(([, d]) => d).filter((d) => d <= JANELA)); // only debts inside the window count for the list
  const atraso = s.desde ? dias(hoje, s.desde) : 0;
  return { ...s, cobrar: cent(s.cobrar), venceHoje: cent(s.venceHoje), juros: cent(s.juros), atraso, faixa: atraso > 0 ? faixaDe(atraso) : null };
}
// Reaction: contacts by result, last contact. Learning from the history of charges.
export function reacao(contatos) {
  const por = {};
  contatos.forEach((c) => { por[c.resultado] = (por[c.resultado] || 0) + 1; });
  const ordenados = [...contatos].sort(maisRecente);
  const respondeu = contatos.length ? 1 - (por.sem_resposta || 0) / contatos.length : null;
  return { total: contatos.length, por, respondeu, ultimo: ordenados[0] || null };
}
// Store texts (billing sheet, tab Configurações), each from its first day late on. Change them there and here together.
const LEMBRAR = (quando) => `Olá, *{nome}*! Tudo bem? 😊\n\nEsta é uma mensagem da Loja Talento para lembrar que seu pagamento no valor de *{valor}* vence ${quando}, referente à sua compra.\n\nVocê pode pagar aqui na loja ou pelo Pix *{pix}*. Em caso de dúvidas, entre em contato conosco. Estamos à disposição!\n\nAgradecemos pela preferência.\n\n_*Se o pagamento já foi realizado, pedimos que desconsidere este aviso*_`;
export const TEXTOS = [
  [15, 'Olá, *{nome}*, tudo bem?\n\nAqui é da Loja Talento. Seu pagamento está em aberto desde *{vencimento}*. O valor atualizado até hoje, já com juros, é de *{valor}*.\n\nQueremos te ajudar a resolver: podemos combinar um parcelamento que caiba no seu bolso. Qual seria a melhor forma para você?\n\nEstamos à disposição!'],
  [8, 'Olá, *{nome}*, tudo bem?\n\nAqui é da Loja Talento. Seu pagamento está em aberto desde *{vencimento}*. O valor atualizado até hoje, já com juros, é de *{valor}*.\n\nConsegue nos informar uma data para acertar? Pode ser aqui na loja ou pelo Pix *{pix}*.\n\nEstamos à disposição!'],
  [1, 'Olá, *{nome}*! Tudo bem? 😊\n\nAqui é da Loja Talento. Identificamos que o pagamento com vencimento em *{vencimento}* ainda está em aberto. O valor atualizado até hoje, já com juros, é de *{valor}*. Pode ter sido só um esquecimento!\n\nVocê pode pagar aqui na loja ou pelo Pix *{pix}*. Se já pagou, nos avise que conferimos aqui.\n\nAgradecemos pela preferência.'],
  [0, LEMBRAR('*hoje*')],
  [-Infinity, LEMBRAR('em *{vencimento}*')],
];
export const PROMESSA_HOJE = 'Bom dia, *{nome}*! Tudo bem? 😊\n\nAqui é da Loja Talento. Passando para lembrar do nosso combinado de pagamento para hoje, no valor atualizado de *{valor}*.\n\nVocê pode pagar aqui na loja ou pelo Pix *{pix}*. Assim que pagar, se puder, nos mande o comprovante por aqui.\n\nMuito obrigado!';
const EMPRESA = /LTDA|EIRELI| ME$|S\/A|S\.A\.|COOPERATIVA|IGREJA|CONSTRUTORA|INDUSTRIA|COMERCIO|MOVEIS|FARMACIA|ASSOCIA|CONDOMINIO/; // called by the full name, a person by the first
export const WHATS = /^55\d{10,11}$/; // phone format WhatsApp accepts
const chamar = (nome) => { const n = String(nome || '').trim().toUpperCase(); return (EMPRESA.test(n) ? n : n.split(/\s+/)[0]).toLowerCase().replace(/(^|\P{L})\p{L}/gu, (c) => c.toUpperCase()); };
// While the client waits (PAUSA or a promise ahead) the older debt was already charged: only what is due today is asked for (user, 2026-12-30).
// A promise for today keeps its own text, with the total.
export const soVenceHoje = (s, e, hoje) => s.atraso > 0 && s.venceHoje >= 1 && e.volta > hoje && e.promessa !== hoje;
// Ready-to-send WhatsApp text (the cashier presses send; nothing is sent by the app). null = nothing to charge, or a case for the law office.
export function mensagemWhats(nome, s, pix, prometeuHoje, soHoje) {
  if (!s.desde || s.cobrar < 1 || s.atraso >= ESCRITORIO) return null;
  if (soHoje) s = { ...s, atraso: 0, cobrar: s.venceHoje };
  const v = {
    nome: chamar(nome),
    valor: s.cobrar.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), vencimento: s.desde.split('-').reverse().join('/'), pix,
  };
  return (prometeuHoje ? PROMESSA_HOJE : TEXTOS.find(([de]) => s.atraso >= de)[1]).replace(/\{(\w+)\}/g, (_, k) => v[k]);
}
// After a contact the client waits: until the promised day if it was still ahead, otherwise PAUSA days. volta = day back on the list; null = never charged.
export function espera(contatos) {
  const ord = [...contatos].sort(maisRecente), promessa = ord.find((c) => c.promessa_em)?.promessa_em || null; // latest promise made
  if (!ord.length) return { volta: null, promessa };
  const dia = diaLocal(ord[0].quando);
  return { volta: promessa > dia ? promessa : add(dia, ord[0].promessa_em ? 1 : PAUSA), promessa };
}
// "Cobrar hoje": only who has a title due exactly today (user, 2026-12-29), whatever else is late. The PAUSA after a contact about an
// older debt does not hide it: only a contact made today, or a promise for a day ahead, does.
export function vencemHoje(clientes, titulos, contatos, hoje) {
  const T = agrupar(titulos), K = agrupar(contatos);
  const todos = clientes.filter((c) => !c.sem_cobranca).map((c) => ({ cliente: c, k: K.get(c.codigo) || [], ...situacao(T.get(c.codigo) || [], hoje) })).filter((x) => x.venceHoje >= 1);
  const lista = todos.filter(({ k }) => { const e = espera(k); return !(e.volta > hoje && (e.volta === e.promessa || k.some((c) => diaLocal(c.quando) === hoje))); }).sort((a, b) => b.venceHoje - a.venceHoje);
  return { lista, esperando: todos.length - lista.length };
}
// "Atrasadas": promised for today first, then the most days late. Excluded clients never appear; the ones waiting are only counted.
export function listaDoDia(clientes, titulos, contatos, hoje) {
  const T = agrupar(titulos), K = agrupar(contatos);
  const todos = clientes.filter((c) => !c.sem_cobranca).map((c) => ({ cliente: c, ...situacao(T.get(c.codigo) || [], hoje), ...espera(K.get(c.codigo) || []) }))
    .filter((x) => x.atrasoJanela > 0 && x.cobrar >= 1); // R$ 1 minimum, as in the billing sheet
  const lista = todos.filter((x) => !(x.volta > hoje)).sort((a, b) => (b.promessa === hoje) - (a.promessa === hoje) || b.atrasoJanela - a.atrasoJanela);
  return { lista, esperando: todos.length - lista.length };
}

// ---- Learning from the client (rule-based, explainable; no AI) ----
const add = (iso, n) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
const diaLocal = (q) => new Date(q).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); // store's day, whatever the device timezone
const POS = ['respondeu', 'prometeu', 'pagou'];
export const TOL = 3; // days of grace after the promised date
const ROT = { whatsapp: 'WhatsApp', telefone: 'telefone', pessoalmente: 'pessoalmente', email: 'e-mail' };
export const rotuloCanal = (c) => ROT[c] || c;
const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

// Promise kept = a title of the client was paid (or left the open report) between the contact and promised date + TOL.
export function promessas(contatos, titulos, hoje) {
  const r = { feitas: 0, cumpridas: 0, quebradas: 0, pendentes: 0 };
  contatos.filter((c) => c.promessa_em && c.resultado === 'prometeu').forEach((c) => {
    const ini = diaLocal(c.quando), fim = add(c.promessa_em, TOL);
    r.feitas++;
    if (titulos.some((t) => { const d = t.pago_em || t.saiu_em; return d && d >= ini && d <= fim; })) r.cumpridas++;
    else if (hoje > fim) r.quebradas++; else r.pendentes++;
  });
  return r;
}
// Channel with the best answer rate (min 2 contacts on it, at least one answer).
export function melhorCanal(contatos) {
  const m = {};
  contatos.forEach((c) => { const x = m[c.canal] || (m[c.canal] = { canal: c.canal, n: 0, ok: 0 }); x.n++; if (POS.includes(c.resultado)) x.ok++; });
  return Object.values(m).filter((x) => x.n >= 2 && x.ok / x.n >= 0.5).map((x) => ({ ...x, taxa: x.ok / x.n })).sort((a, b) => b.taxa - a.taxa || b.n - a.n)[0] || null;
}
// (a channel answering less than half the time is not "best", even if it is the only one)
// Weekday with most answers; needs 3 answers and 2 on the same weekday.
export function melhorDia(contatos) {
  const pos = contatos.filter((c) => POS.includes(c.resultado));
  if (pos.length < 3) return null;
  const n = {}; pos.forEach((c) => { const d = new Date(diaLocal(c.quando) + 'T12:00:00Z').getUTCDay(); n[d] = (n[d] || 0) + 1; });
  const [d, q] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return q >= 2 ? { dia: NOMES_DIA[d], n: q, de: pos.length } : null;
}
// True when most late-paid titles were paid right after a contact (min 3 late titles).
export function soPagaDepoisDeCobrar(titulos, contatos) {
  const tarde = titulos.filter((t) => t.pago_em && t.pago_em > t.vencimento);
  if (tarde.length < 3) return false;
  const diasContato = contatos.map((c) => diaLocal(c.quando)); // once per contact, not per title x contact
  const comContato = tarde.filter((t) => diasContato.some((d) => d > t.vencimento && d <= t.pago_em));
  return comContato.length / tarde.length >= 0.75;
}
// Next action, first matching rule wins. Owner decisions come first.
export function sugestao({ s, p, pr, k }) {
  const ultimos = [...k].sort(maisRecente).slice(0, 3);
  const canal = melhorCanal(k);
  let acao, motivo;
  if (s.atraso < 0 && !(s.cobrar < 1) && pr.cumpridas >= 2 && !pr.quebradas) [acao, motivo] = ['Só lembrar um dia antes do vencimento', `cumpriu ${pr.cumpridas} promessas`];
  else if (s.atraso === 0 && s.venceHoje >= 1) [acao, motivo] = ['Lembrar pelo WhatsApp', 'vence hoje'];
  else if (!(s.atraso > 0) || s.cobrar < 1) [acao, motivo] = ['Nada a fazer agora', s.atraso > 0 ? 'falta menos de R$ 1,00' : 'sem atraso'];
  else if (s.atraso >= ESCRITORIO) [acao, motivo] = ['Decisão do dono: enviar ao escritório', 'mais de 5 anos de atraso'];
  else if (pr.quebradas >= 2) [acao, motivo] = ['Ligar ou ir pessoalmente', `quebrou ${pr.quebradas} promessas`];
  else if (ultimos.length === 3 && ultimos.every((c) => c.resultado === 'sem_resposta' && c.canal === 'whatsapp')) [acao, motivo] = ['Trocar o WhatsApp por telefone', '3 cobranças seguidas sem resposta no WhatsApp'];
  else [acao, motivo] = [`Cobrar por ${canal ? rotuloCanal(canal.canal) : 'WhatsApp'}`, canal ? 'é o canal que mais responde' : k.length ? 'nenhum canal se destacou ainda' : 'ainda sem histórico de cobranças'];
  return { acao, motivo, poucosDados: k.length < 3 };
}

// ---- Birthdays ----
export const ATRASADOS = 3; // days back still shown when not sent: covers the weekend plus a holiday on Friday
const mesmoDia = (md, iso) => md === iso.slice(5) || md === '02-29' && iso.endsWith('02-28') && add(iso, 1).endsWith('03-01'); // born on Feb 29: Feb 28 in common years
const SEM_VIDA = /ESP[OÓ]LIO|[OÓ]BITO/i; // more marks of a deceased client, besides FORA
// HighSoft phone fields are free text: "(  )   -", no area code, leading zeros, no 9, words glued to it. Only mobile numbers are accepted.
// conferir: the area code (48) or the 9 was guessed. null = empty, landline or unreadable.
export function foneZap(bruto) {
  for (const parte of String(bruto || '').match(/[\d()\s.+-]{8,}/g) || []) {
    let n = parte.replace(/\D/g, '').replace(/^0+/, ''), conferir = false;
    if (/^55\d{10,11}$/.test(n)) n = n.slice(2).replace(/^0+/, '');
    if (n.length === 8 || n.length === 9) { n = '48' + n; conferir = true; }
    if (/^\d\d[6-9]\d{7}$/.test(n)) { n = n.slice(0, 2) + '9' + n.slice(2); conferir = true; }
    if (/^[1-9][1-9]9\d{8}$/.test(n)) return { tel: '55' + n, conferir };
  }
  return null;
}
// The number already used for charging wins; the one in the birthday report confirms it or raises a warning.
// ruins: numbers already tried and marked as not working (tel -> reason). Skipped every year, until the record brings another one.
function escolherFone(a, c, ruins) {
  const bom = (f) => f && !ruins?.has(f.tel) ? f : null, lidos = [foneZap(c?.telefone), foneZap(a.telefone)], [k, h] = lidos.map(bom), f = k || h;
  if (!f) { const ruim = lidos.find(Boolean); return { telefone: '', outro: '', conferir: false, ruim: ruim?.tel, motivo: ruins?.get(ruim?.tel) }; }
  const igual = k && h && k.tel === h.tel;
  return { telefone: f.tel, outro: k && h && !igual ? h.tel : '', conferir: igual ? k.conferir && h.conferir : f.conferir };
}
export const MOTIVOS = { numero_errado: 'O número não é da pessoa', nao_existe: 'O número não existe ou não tem WhatsApp', sem_contato: 'Não consegui contato' };
// falhas: { codigo, ano, motivo, telefone }, oldest first. 'tentar' = put back by hand: forgets what came before it.
function lerFalhas(falhas) {
  const m = new Map();
  falhas.forEach((f) => {
    if (f.motivo === 'tentar') { m.delete(f.codigo); return; }
    const x = m.get(f.codigo) || { ruins: new Map(), anos: new Set() }; m.set(f.codigo, x);
    f.motivo === 'sem_contato' ? x.anos.add(f.ano) : x.ruins.set(f.telefone, f.motivo);
  });
  return m;
}
// lista: { codigo, nome, telefone, aniversario: 'MM-DD' }. tirados: { codigo, fora }, oldest first, the last one wins. Never reads titles: this screen knows nothing about debts.
// Same exclusions as charging: deceased, law office, or asked not to be contacted.
export function aniversariantes(lista, clientes, parabens, tirados, falhas, hoje) {
  const C = new Map(clientes.map((c) => [c.codigo, c])), feitos = new Set(parabens.map((p) => `${p.codigo}|${p.ano}`)), tirado = new Map(tirados.map((t) => [t.codigo, t.fora])), F = lerFalhas(falhas);
  const r = { enviar: [], semWhats: [], enviadas: [], tirados: [], falhas: [], fora: 0 };
  for (let n = 0; n <= ATRASADOS; n++) {
    const dia = add(hoje, -n), ano = +dia.slice(0, 4); // year of the birthday, not of today: Dec 31 seen on Jan 2
    lista.filter((a) => mesmoDia(a.aniversario, dia)).forEach((a) => {
      const c = C.get(a.codigo), x = { codigo: a.codigo, nome: a.nome, ...escolherFone(a, c, F.get(a.codigo)?.ruins), dia, ano, atras: n };
      if (c?.sem_cobranca || FORA.test(a.nome) || FORA.test(c?.nome) || SEM_VIDA.test(a.nome)) r.fora++;
      else if (tirado.get(a.codigo)) r.tirados.push(x);
      else if (feitos.has(`${a.codigo}|${ano}`)) r.enviadas.push(x);
      else if (F.get(a.codigo)?.anos.has(ano)) r.falhas.push({ ...x, motivo: 'sem_contato' });
      else if (x.motivo) r.falhas.push(x);
      else (x.telefone ? r.enviar : r.semWhats).push(x);
    });
  }
  return r;
}
// Months nobody was loaded for: today's and, in the last days of a month, the next one. An empty list must not read as "nobody today".
export const mesesFaltando = (lista, hoje) => [...new Set([hoje, add(hoje, 5)].map((d) => d.slice(5, 7)))].filter((m) => !lista.some((a) => a.aniversario.startsWith(m)));
// Months the birthday file seems to bring only in part. dias: sorted 'MM-DD'.
export const mesesIncompletos = (dias) => [...new Set(dias.map((d) => d.slice(0, 2)))].filter((m) => { const l = dias.filter((d) => d.startsWith(m)).map((d) => +d.slice(3)); return l[0] > 3 || l.at(-1) < 26; });
export const quandoFoi = ({ dia, atras }) => { const d = NOMES_DIA[new Date(dia).getUTCDay()]; return !atras ? 'hoje' : atras === 1 ? 'ontem' : `${['sábado', 'domingo'].includes(d) ? 'no' : 'na'} ${d}`; };
// Owner's text (2026-12-29), word for word; only the name changes. Same text for the days before.
export const mensagemNiver = (x) => `Olá, ${chamar(x.nome)}! Aqui é da Loja Talento.\n\nParabéns pelo seu dia! Um só dia não é suficiente para dizer o quanto sua parceria é importante para nós. Mesmo assim, desejamos um dia de muita felicidade, que o seu aniversário seja incrível e que Deus abençoe grandemente a sua Vida. Esperamos ter você conosco por muitos e muitos outros aniversários.`;

// ---- Summary screen ----
export function resumoGeral(clientes, titulos, contatos, hoje) {
  const soma = (l) => l.reduce((s, t) => s + t.valor, 0);
  // Return credits pay the client's own oldest debts first, as in situacao; one dated ahead only pays debts not yet due.
  // Otherwise a band goes negative, or one client's credit hides what another one owes.
  const abertos = [...agrupar(titulos.filter(aberto)).values()].flatMap((l) => {
    let resto = 0, futuro = 0;
    l.forEach((t) => { if (t.valor < 0) { if (t.vencimento <= hoje) resto -= t.valor; else futuro -= t.valor; } });
    const saldos = l.filter((t) => t.valor > 0).sort((a, b) => dias(a.vencimento, b.vencimento)).map((t) => {
      if (t.vencimento > hoje) { resto += futuro; futuro = 0; }
      const pago = Math.min(resto, t.valor); resto -= pago; return { vencimento: t.vencimento, valor: t.valor - pago };
    });
    return [...saldos, { vencimento: '9999-12-31', valor: -resto - futuro }]; // what is left of the credit: on time, due on no day
  });
  const faixa = (t) => { const a = dias(hoje, t.vencimento); return a <= 0 ? 'no_prazo' : faixaDe(a); };
  const porFaixa = {};
  abertos.forEach((t) => { const f = faixa(t), x = porFaixa[f] || (porFaixa[f] = { valor: 0 }); x.valor += t.valor; });
  const recebido = (n) => { const desde = add(hoje, -n); return titulos.filter((t) => t.pago_em && t.pago_em > desde && t.pago_em <= hoje).reduce((s, t) => s + (t.valor_pago ?? t.valor), 0); };
  const T = agrupar(titulos), K = agrupar(contatos);
  const ativos = clientes.filter((c) => !c.sem_cobranca).map((c) => {
    const t = T.get(c.codigo) || [], s = situacao(t, hoje), k = (K.get(c.codigo) || []).filter((x) => x.promessa_em >= s.desde); // a promise older than the open debt was about one already paid
    return { c, s, p: perfil(t), pr: promessas(k, t, hoje) };
  });
  const devem = ativos.filter((x) => x.s.atraso > 0 && x.s.cobrar >= 1), antigos = devem.filter((x) => !x.s.atrasoJanela);
  return {
    porFaixa,
    venceHoje: soma(abertos.filter((t) => t.vencimento === hoje)),
    proximos7: soma(abertos.filter((t) => t.vencimento > hoje && t.vencimento <= add(hoje, 7))),
    recebido7: recebido(7), recebido30: recebido(30),
    pagosAte: titulos.reduce((m, t) => t.pago_em > m ? t.pago_em : m, ''), // last receipt loaded: the paid report comes once a week
    quebradas: devem.filter((x) => x.pr.quebradas > 0).map((x) => x.c),
    piorando: devem.filter((x) => x.p && ['adiantado', 'no_dia'].includes(x.p.faixa) && x.s.atraso > 7).map((x) => x.c),
    antigas: { qtd: antigos.length, valor: cent(antigos.reduce((v, x) => v + Math.max(0, x.s.cobrar - x.s.juros), 0)) },
    maiores: devem.sort((a, b) => b.s.cobrar - a.s.cobrar).slice(0, 10).map((x) => x.c),
  };
}

// ---- Fechar valor: products whose prices add up to a given amount. Everything in cents, never in decimals. ----
export const TETO_VALOR = 1000000; // R$ 10.000,00: the search memory grows with the amount
export function centavos(texto) { // "R$ 1.234,56", "33,40", "33.40" or "33"; null when it is not an amount
  let s = String(texto ?? '').replace(/R\$|\s/g, '');
  if (s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}
export const ACRESCIMO = 30; // % (user, 2026-12-30)
export const comAcrescimo = (c) => Math.round(c * (100 + ACRESCIMO) / 100); // cents in, cents out
// Fills every amount reachable with the products in this order, never above the quantity of each one, and stops on the target.
function alcancar(itens, alvo, teto, fim) {
  const de = new Int32Array(teto + 1).fill(-1), usados = new Int32Array(teto + 1); de[0] = -2; // de: last product used to reach the amount; usados: how many of it
  let completo = true;
  for (let i = 0; i < itens.length && de[alvo] === -1; i++) {
    if (Date.now() > fim) { completo = false; break; }
    const { preco, quantidade } = itens[i];
    for (let s = preco; s <= teto; s++) {
      if (de[s] !== -1 || de[s - preco] === -1) continue;
      const u = de[s - preco] === i ? usados[s - preco] : 0;
      if (u < quantidade) { de[s] = i; usados[s] = u + 1; }
    }
  }
  const montar = (s) => { const r = []; for (; s > 0; s -= itens[de[s]].preco * usados[s]) r.push({ ...itens[de[s]], usar: usados[s] }); return r; };
  return { de, montar, completo };
}
export const chaveDe = (c) => c.map((x) => `${x.codigo}:${x.preco}:${x.usar}`).sort().join('|');
// Product of the list by its code, typed with or without spaces and leading zeros.
export const acharCodigo = (produtos, codigo) => { const n = (c) => String(c).trim().toUpperCase().replace(/^0+(?=.)/, ''); return produtos.find((p) => n(p.codigo) === n(codigo)); };
// evitar: keys of combinations already shown. Returns { exatas: [combination], perto: { total, itens } | null, completo }. A combination is [{ codigo, descricao, preco, quantidade, usar }], preco in cents.
export function fecharValor(produtos, alvo, { limite = 5, ms = 3000, sorteio = Math.random, evitar = new Set() } = {}) {
  const teto = alvo + Math.min(alvo, 1000); // up to R$ 10,00 above, for the closest one
  const itens = produtos.map((p) => ({ ...p, preco: Math.round(Number(p.preco) * 100), quantidade: Math.floor(Number(p.quantidade)) })).filter((p) => p.preco > 0 && p.preco <= teto && p.quantidade > 0); // whole units only
  const embaralhar = () => { for (let i = itens.length - 1; i > 0; i--) { const j = Math.floor(sorteio() * (i + 1)); [itens[i], itens[j]] = [itens[j], itens[i]]; } };
  const fim = Date.now() + ms, achadas = new Map(); let extra = fim;
  const guardar = (c) => { if (!evitar.has(chaveDe(c))) achadas.set(chaveDe(c), c); };
  itens.forEach((x) => { const usar = alvo / x.preco; if (Number.isInteger(usar) && usar <= x.quantidade) guardar([{ ...x, usar }]); }); // one product alone is the best answer: the rounds below could miss it
  for (let n = 0; n < 60 && Date.now() < extra; n++) { // each order of the products gives another combination
    embaralhar();
    const r = alcancar(itens, alvo, teto, extra);
    if (r.de[alvo] === -1) {
      if (n) break; // out of time on a later round: keep what was found
      let d = 1; while (d <= alvo && !(d < alvo && r.de[alvo - d] !== -1) && !(alvo + d <= teto && r.de[alvo + d] !== -1)) d++;
      if (d > alvo) return { exatas: [], perto: null, completo: r.completo };
      const total = d < alvo && r.de[alvo - d] !== -1 ? alvo - d : alvo + d;
      return { exatas: [], perto: { total, itens: r.montar(total) }, completo: r.completo };
    }
    if (!n) extra = Math.min(fim, Date.now() + 700);
    const c = r.montar(alvo).sort((a, b) => b.preco * b.usar - a.preco * a.usar);
    guardar(c);
  }
  const unidades = (c) => c.reduce((t, x) => t + x.usar, 0);
  return { exatas: [...achadas.values()].sort((a, b) => unidades(a) - unidades(b) || a.length - b.length).slice(0, limite), perto: null, completo: true };
}
