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
// One pass per client instead of scanning every title for every client (1.5k clients x 10k titles).
export const agrupar = (lista) => { const m = new Map(); lista.forEach((x) => { if (!m.has(x.cliente)) m.set(x.cliente, []); m.get(x.cliente).push(x); }); return m; };
export const faixaDe = (d) => d < 0 ? 'adiantado' : d === 0 ? 'no_dia' : d <= 7 ? 'ate7' : d <= 30 ? 'de8a30' : 'mais30';
// Lower median: always a real delay (no rounding of .5, no -0); same as percentile_disc(0.5) in SQL.
const mediana = (v) => [...v].sort((x, y) => x - y)[(v.length - 1) >> 1];
const maisRecente = (a, b) => Date.parse(b.quando) - Date.parse(a.quando); // timestamps may carry different offsets
export const JANELA = 90; // "Cobrar hoje" only lists debts up to 90 days late (user, 2026-12-19); older ones are "dívidas antigas"

// How the client usually pays: median delay of received titles. null = no history yet.
export function perfil(titulos) {
  const atrasos = titulos.filter((t) => t.pago_em).map((t) => dias(t.pago_em, t.vencimento));
  if (!atrasos.length) return null;
  const m = mediana(atrasos);
  return { faixa: faixaDe(m), mediana: m, n: atrasos.length };
}
// Where the client stands today: worst open overdue title. Not yet due = null.
export function situacao(titulos, hoje) {
  const abertos = titulos.filter((t) => !t.pago_em);
  const atraso = Math.max(-9999, ...abertos.map((t) => dias(hoje, t.vencimento)));
  return { aberto: abertos.reduce((s, t) => s + t.valor, 0), qtd: abertos.length, atraso, faixa: abertos.length && atraso > 0 ? faixaDe(atraso) : null };
}
// Reaction: contacts by result, last contact. Learning from the history of charges.
export function reacao(contatos) {
  const por = {};
  contatos.forEach((c) => { por[c.resultado] = (por[c.resultado] || 0) + 1; });
  const ordenados = [...contatos].sort(maisRecente);
  const respondeu = contatos.length ? 1 - (por.sem_resposta || 0) / contatos.length : null;
  return { total: contatos.length, por, respondeu, ultimo: ordenados[0] || null };
}
// Ready-to-send WhatsApp text (the cashier presses send; nothing is sent by the app). null = nothing open.
export function mensagemWhats(nome, titulos, hoje) {
  const abertos = titulos.filter((t) => !t.pago_em), vencidos = abertos.filter((t) => t.vencimento < hoje);
  if (!abertos.length) return null;
  const pn = String(nome || '').trim().split(/\s+/)[0].toLowerCase().replace(/^./, (c) => c.toUpperCase());
  const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), br = (d) => d.split('-').reverse().join('/');
  const soma = (l) => l.reduce((s, t) => s + t.valor, 0), ini = `Olá, ${pn}! Aqui é da Loja Talento.`, fim = 'Qualquer dúvida, estamos à disposição.';
  if (vencidos.length) return `${ini} Consta em aberto conosco o valor de *${brl(soma(vencidos))}*, vencido desde *${br(vencidos.map((t) => t.vencimento).sort()[0])}*. Podemos combinar o pagamento? ${fim}`;
  const prox = abertos.map((t) => t.vencimento).sort()[0];
  return `${ini} Passando para lembrar que o valor de *${brl(soma(abertos.filter((t) => t.vencimento === prox)))}* vence em *${br(prox)}*. ${fim}`;
}
// Today's call list: overdue first (most days), then promises due today or earlier. Excluded clients never appear.
export function listaDoDia(clientes, titulos, contatos, hoje) {
  const T = agrupar(titulos), K = agrupar(contatos);
  return clientes.filter((c) => !c.sem_cobranca).map((c) => {
    const t = T.get(c.codigo) || [], k = K.get(c.codigo) || [];
    const s = situacao(t, hoje), r = reacao(k);
    // only debts inside the window count here; a client with an old debt AND a recent one still shows up
    const atrasoJanela = Math.max(0, ...t.filter((x) => !x.pago_em).map((x) => dias(hoje, x.vencimento)).filter((d) => d <= JANELA));
    const promessa = [...k].filter((x) => x.resultado === 'prometeu' && x.promessa_em).sort(maisRecente)[0]?.promessa_em || null; // latest promise made
    return { cliente: c, ...s, atrasoJanela, perfil: perfil(t), reacao: r, promessa };
  }).filter((x) => x.atrasoJanela > 0 && (!x.promessa || x.promessa < hoje)).sort((a, b) => b.atrasoJanela - a.atrasoJanela);
}

// ---- Learning from the client (rule-based, explainable; no AI) ----
const add = (iso, n) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
const diaLocal = (q) => new Date(q).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); // store's day, whatever the device timezone
const POS = ['respondeu', 'prometeu', 'pagou'];
export const TOL = 3; // days of grace after the promised date
const ROT = { whatsapp: 'WhatsApp', telefone: 'telefone', pessoalmente: 'pessoalmente', email: 'e-mail' };
export const rotuloCanal = (c) => ROT[c] || c;
const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

// Promise kept = a title of the client was paid between the contact and promised date + TOL.
export function promessas(contatos, titulos, hoje) {
  const r = { feitas: 0, cumpridas: 0, quebradas: 0, pendentes: 0 };
  contatos.filter((c) => c.promessa_em && c.resultado === 'prometeu').forEach((c) => {
    const ini = diaLocal(c.quando), fim = add(c.promessa_em, TOL);
    r.feitas++;
    if (titulos.some((t) => t.pago_em && t.pago_em >= ini && t.pago_em <= fim)) r.cumpridas++;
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
  if (s.atraso > 30) [acao, motivo] = ['Decisão do dono: conversar pessoalmente ou enviar ao escritório', `${s.atraso} dias de atraso`];
  else if (pr.quebradas >= 2) [acao, motivo] = ['Ligar ou ir pessoalmente', `quebrou ${pr.quebradas} promessas`];
  else if (ultimos.length === 3 && ultimos.every((c) => c.resultado === 'sem_resposta' && c.canal === 'whatsapp')) [acao, motivo] = ['Trocar o WhatsApp por telefone', '3 cobranças seguidas sem resposta no WhatsApp'];
  else if (pr.cumpridas >= 2 && pr.quebradas === 0) [acao, motivo] = ['Só lembrar um dia antes do vencimento', `cumpriu ${pr.cumpridas} promessas`];
  else if (s.atraso > 0) [acao, motivo] = [`Cobrar por ${canal ? rotuloCanal(canal.canal) : 'WhatsApp'}`, canal ? 'é o canal que mais responde' : 'ainda sem histórico de cobranças'];
  else [acao, motivo] = ['Nada a fazer agora', 'sem atraso'];
  return { acao, motivo, poucosDados: k.length < 3 };
}

// ---- Summary screen ----
export function resumoGeral(clientes, titulos, contatos, hoje) {
  const abertos = titulos.filter((t) => !t.pago_em), soma = (l) => l.reduce((s, t) => s + t.valor, 0);
  const faixa = (t) => { const a = dias(hoje, t.vencimento); return a <= 0 ? 'no_prazo' : faixaDe(a); };
  const porFaixa = {};
  abertos.forEach((t) => { const f = faixa(t), x = porFaixa[f] || (porFaixa[f] = { valor: 0, qtd: 0 }); x.valor += t.valor; x.qtd++; });
  const recebido = (n) => { const desde = add(hoje, -n); return titulos.filter((t) => t.pago_em && t.pago_em > desde && t.pago_em <= hoje).reduce((s, t) => s + (t.valor_pago ?? t.valor), 0); };
  const T = agrupar(titulos), K = agrupar(contatos);
  const por = (c) => ({ t: T.get(c.codigo) || [], k: K.get(c.codigo) || [] });
  const ativos = clientes.filter((c) => !c.sem_cobranca).map((c) => { const { t, k } = por(c); const atr = t.filter((x) => !x.pago_em && dias(hoje, x.vencimento) > 0); return { c, s: situacao(t, hoje), p: perfil(t), pr: promessas(k, t, hoje), atrasado: soma(atr), recente: atr.some((x) => dias(hoje, x.vencimento) <= JANELA) }; });
  const antigos = ativos.filter((x) => x.atrasado > 0 && !x.recente);
  return {
    porFaixa,
    venceHoje: soma(abertos.filter((t) => t.vencimento === hoje)),
    proximos7: soma(abertos.filter((t) => t.vencimento > hoje && t.vencimento <= add(hoje, 7))),
    recebido7: recebido(7), recebido30: recebido(30),
    quebradas: ativos.filter((x) => x.pr.quebradas > 0 && x.s.qtd > 0).map((x) => x.c),
    piorando: ativos.filter((x) => x.p && ['adiantado', 'no_dia'].includes(x.p.faixa) && x.s.atraso > 7).map((x) => x.c),
    antigas: { qtd: antigos.length, valor: soma(antigos.flatMap((x) => por(x.c).t.filter((t) => !t.pago_em && dias(hoje, t.vencimento) > 0))) },
    maiores: ativos.filter((x) => x.atrasado > 0).sort((a, b) => b.atrasado - a.atrasado).slice(0, 10).map((x) => ({ c: x.c, valor: x.atrasado })),
  };
}
