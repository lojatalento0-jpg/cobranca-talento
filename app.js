import { api } from './api.js?v=10'; // same ?v= on every file: bump all together on publish
import { FAIXAS, FORA, perfil, situacao, reacao, listaDoDia, espera, promessas, melhorCanal, melhorDia, soPagaDepoisDeCobrar, sugestao, resumoGeral, rotuloCanal, agrupar, dias, JANELA, PAUSA, mensagemWhats } from './logica.js?v=10';
import { lerArquivos } from './carga.js?v=10';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (iso) => { // DD/MM, with the year only when it is not the current one
  if (!iso) return '—';
  const [a, m, d] = (iso.length > 10 ? new Date(iso).toLocaleDateString('en-CA') : iso).split('-');
  return a === api.hoje.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a}`;
};
const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); // HighSoft names come without accents, phone keyboards add them
const emGeral = (n) => n ? `${Math.abs(n)} ${Math.abs(n) === 1 ? 'dia' : 'dias'} ${n < 0 ? 'antes' : 'depois'}` : 'no dia';
const RESULTADOS = { sem_resposta: 'Sem resposta', respondeu: 'Respondeu', prometeu: 'Prometeu pagar', pagou: 'Pagou', recusou: 'Recusou' };
const linha = (rot, v, cor = '') => `<div class="rl"><span>${cor ? `<i class="ponto ${cor}"></i>` : ''}${rot}</span><b>${brl(v)}</b></div>`;
const VAZIO = () => ({ clientes: [], titulos: [], contatos: [], config: {} });
let D = VAZIO(), aba = 'hoje', filtro = '', busca = '', ficha = null;
let T = new Map(), K = new Map(), R = {}; // titles/contacts by client; per-client summary cache
const MAX = 150; // cards drawn at once; the rest is reached by search
let L = {}; // whole-list results (Cobrar hoje, Resumo): recomputed only when data changes, not on every tab switch
const indexar = () => { D.clientes.forEach((c) => { c.sem_cobranca ||= FORA.test(c.nome); }); T = agrupar(D.titulos); K = agrupar(D.contatos); R = {}; L = {}; };

const chip = (faixa, prefixo = '') => faixa ? `<span class="chip ${FAIXAS[faixa].cor}">${prefixo}${FAIXAS[faixa].rotulo}</span>` : '';
const por = (cod) => ({ t: T.get(cod) || [], k: K.get(cod) || [] });

function resumo(c) {
  if (R[c.codigo]) return R[c.codigo];
  const { t, k } = por(c.codigo), s = situacao(t, api.hoje), p = perfil(t), r = reacao(k);
  return (R[c.codigo] = { c, s, p, r, e: espera(k) });
}
const cartoes = (lista) => lista.slice(0, MAX).map(cartao).join('') + (lista.length > MAX ? `<p class="meta">Mostrando ${MAX} de ${lista.length}. Use a busca em Clientes para achar os outros.</p>` : '');
function cartao({ c, s, p, r, e }) {
  const cor = s.faixa ? FAIXAS[s.faixa].cor : p ? FAIXAS[p.faixa].cor : '';
  return `<button type="button" class="cartao cli ${cor}" data-cod="${esc(c.codigo)}"><span class="linha"><strong>${esc(c.nome)}</strong><span class="valor">${s.qtd ? brl(s.atraso > 0 || s.desde && s.cobrar > s.aberto + s.juros ? s.cobrar : s.aberto + s.juros) : '—'}</span></span>
    <span class="etiquetas">${e.promessa === api.hoje ? '<span class="chip promessa">Prometeu pagar hoje</span>' : ''}${p ? chip(p.faixa, 'Costuma pagar: ') : '<span class="chip">Sem histórico</span>'}${s.faixa ? chip(s.faixa, `Hoje ${s.atraso}d: `) : ''}<span>${r.ultimo ? `Último contato: ${data(r.ultimo.quando)} (${RESULTADOS[r.ultimo.resultado]})` : 'Nunca cobrado'}</span></span></button>`;
}

function telaHoje() {
  const { lista, esperando } = (L.hoje ||= listaDoDia(D.clientes, D.titulos, D.contatos, api.hoje));
  return `<h2 tabindex="-1">Cobrar hoje</h2><p class="meta"><b>${lista.length} na lista</b>, com atraso de até ${JANELA} dias, do mais atrasado ao menos. Valor de hoje, com juros e com os créditos descontados.</p>
    <p class="meta">${esperando ? `Fora da lista por enquanto: ${esperando} (cobrança há menos de ${PAUSA} dias ou pagamento prometido). ` : ''}Dívidas mais antigas estão no Resumo.</p>
    <div class="lista">${cartoes(lista.map((x) => resumo(x.cliente))) || '<p class="vazio">Ninguém para cobrar hoje.</p>'}</div>`;
}
function listaClientes() {
  const faixaCli = (x) => x.s.faixa || x.p?.faixa || '';
  const q = semAcento(busca.trim());
  const vis = D.clientes.filter((c) => !q || (c._n ||= semAcento(c.nome)).includes(q) || c.codigo === q).map(resumo).filter((x) => !filtro || faixaCli(x) === filtro);
  return cartoes(vis) || '<p class="vazio">Nenhum cliente encontrado.</p>';
}
function telaClientes() {
  const filtros = [['', 'Todos'], ...Object.entries(FAIXAS).map(([k, v]) => [k, v.rotulo])];
  return `<h2 tabindex="-1">Clientes</h2><p class="meta">A cor mostra como o cliente está hoje; se está em dia, como costuma pagar.</p>
    <label class="campo">Buscar cliente<input id="busca" type="search" placeholder="Nome ou código" value="${esc(busca)}"></label>
    <div class="filtros" role="group" aria-label="Faixa">${filtros.map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${filtro === k}">${l}</button>`).join('')}</div>
    <div class="lista" id="lista">${listaClientes()}</div>`;
}
function saber({ c, s, p, r }, t, k) {
  const pr = promessas(k, t, api.hoje), canal = melhorCanal(k), dia = melhorDia(k), sug = sugestao({ s, p, pr, k });
  const paga = `<li>Costuma pagar: ${p ? `${chip(p.faixa)} <span class="meta">${p.n === 1 ? '1 título pago' : `${p.n} títulos pagos`}, em geral ${emGeral(p.mediana)}</span>` : 'sem histórico de pagamento'}</li>
    <li>Reação às cobranças: ${r.total ? `${r.total} contato(s), respondeu em ${Math.round(r.respondeu * 100)}%; ` + Object.entries(r.por).map(([x, n]) => `${RESULTADOS[x]}: ${n}`).join(', ') : 'ainda sem cobranças registradas'}</li>`;
  if (c.sem_cobranca) return `<section class="cartao saber"><h3>Histórico do cliente</h3><ul>${paga}</ul></section>`;
  return `<section class="cartao saber"><h3>O que o app aprendeu</h3>
    <div class="sugestao"><strong>Próxima ação: ${esc(sug.acao)}</strong><span class="meta">Motivo: ${esc(sug.motivo)}</span>${sug.poucosDados ? '<span class="chip">Poucos dados ainda</span>' : ''}</div>
    <ul>${paga}
    <li>Promessas: ${pr.feitas ? `cumpriu ${pr.cumpridas} de ${pr.feitas}${pr.quebradas ? `, quebrou ${pr.quebradas}` : ''}${pr.pendentes ? `, ${pr.pendentes} a vencer` : ''}` : 'nenhuma registrada'}</li>
    <li>Canal que mais responde: ${canal ? `${rotuloCanal(canal.canal)} (${canal.ok} de ${canal.n})` : 'ainda sem dados'}</li>
    <li>Melhor dia para cobrar: ${dia ? `${dia.dia} (${dia.n} de ${dia.de} respostas)` : 'ainda sem dados'}</li>
    ${soPagaDepoisDeCobrar(t, k) ? '<li>Costuma pagar só depois de ser cobrado</li>' : ''}</ul></section>`;
}
function telaResumo() {
  const g = (L.resumo ||= resumoGeral(D.clientes, D.titulos, D.contatos, api.hoje));
  const faixas = [['no_prazo', 'No prazo', 'verde'], ['ate7', 'Até 7 dias de atraso', 'amarelo'], ['de8a30', '8 a 30 dias de atraso', 'laranja'], ['mais30', 'Mais de 30 dias de atraso', 'vermelho']];
  const total = Object.values(g.porFaixa).reduce((s, x) => s + x.valor, 0);
  const lista = (titulo, nota, itens) => `<h3>${titulo} (${itens.length})</h3>${nota ? `<p class="meta">${nota}</p>` : ''}${cartoes(itens.map(resumo)) || '<p class="vazio">Ninguém.</p>'}`;
  return `<h2 tabindex="-1">Resumo</h2><p class="meta">Quadro geral da cobrança, sem juros e com os créditos descontados.</p>
    <div class="grade"><section class="cartao"><h3>A receber</h3>${faixas.map(([k, r, c]) => linha(r, g.porFaixa[k]?.valor || 0, c)).join('')}<div class="rl total"><span>Total</span><b>${brl(total)}</b></div></section>
    <section class="cartao"><h3>Vencimentos e entradas</h3>${linha('Vence hoje', g.venceHoje)}${linha('Vence nos próximos 7 dias', g.proximos7)}${linha('Quitado nos últimos 7 dias', g.recebido7)}${linha('Quitado nos últimos 30 dias', g.recebido30)}<p class="meta">Quitado: títulos pagos por inteiro, até ${data(g.pagosAte)}. Pagamento de uma parte não entra. Para trazer os mais novos, escolha também o relatório de títulos pagos em Atualizar dados.</p></section>
    <section class="cartao"><h3>Dívidas antigas</h3><p class="meta">Clientes cujo atraso passa de ${JANELA} dias. Ficam fora do Cobrar hoje: procure em Clientes.</p>${linha(`${g.antigas.qtd} clientes`, g.antigas.valor, 'vermelho')}</section></div>
    ${lista('Promessas não cumpridas', 'Prometeram pagar, passou o prazo e ainda devem.', g.quebradas)}
    ${lista('Estão piorando', 'Costumavam pagar em dia e passaram de 7 dias de atraso.', g.piorando)}
    ${lista('Maiores devedores em atraso', 'Valor vencido, já com juros até hoje.', g.maiores)}`;
}
const fone = (n) => { const m = String(n || '').match(/^55(\d\d)(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n || 'sem telefone'; };
function zap({ c, s, e }) {
  if (c.sem_cobranca) return '<p class="aviso atencao"><b>Não cobrar.</b> Está com o escritório, faleceu, ou foi pedido para não cobrar.</p>';
  const msg = mensagemWhats(c.nome, s, D.config.pix, e.promessa === api.hoje);
  if (!msg) return '';
  if (!/^55\d{10,11}$/.test(c.telefone || '')) return '<p class="meta">Sem WhatsApp cadastrado na Carteira.</p>';
  return `<a class="btn principal largo" id="zap" href="https://wa.me/${c.telefone}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener noreferrer">Cobrar pelo WhatsApp</a>`;
}
// Each open title under the total, oldest first, without interest: the sum is what HighSoft shows.
function abertos(t) {
  const l = t.filter((x) => !x.pago_em && !x.saiu_em).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  if (!l.length) return '';
  const n = l.filter((x) => x.valor > 0).length, total = Math.round(l.reduce((v, x) => v + x.valor, 0) * 100) / 100 + 0;
  const quando = (x) => { const d = dias(api.hoje, x.vencimento); return x.valor < 0 ? `Crédito de devolução de ${data(x.vencimento)}` : d > 0 ? `Venceu ${data(x.vencimento)}, há ${d} ${d === 1 ? 'dia' : 'dias'}` : d ? `Vence ${data(x.vencimento)}` : 'Vence hoje'; };
  return `<div class="titulos"><div class="rl cab"><span>Em aberto, sem juros (${n} ${n === 1 ? 'título' : 'títulos'})</span><b>${brl(total)}</b></div>${l.map((x) => `<div class="rl"><span>${quando(x)}<small>Título ${esc(x.numero)}</small></span><b>${brl(x.valor)}</b></div>`).join('')}</div>`;
}
function conta({ c, s, e }) {
  const volta = () => { const { t, k } = por(c.codigo); return listaDoDia([c], t, k, e.volta).lista.length; }; // a debt past the window never comes back to the list
  const saldo = Math.round((s.aberto + s.juros) * 100) / 100;
  if (!s.desde) return `<section class="cartao conta"><p>${saldo < 0 ? `Tem ${brl(-saldo)} de crédito na loja.` : saldo > 0 ? `Nada vencido: o crédito cobriu. Ainda vai vencer ${brl(saldo)}.` : 'Nada em aberto.'}</p>${abertos(por(c.codigo).t)}</section>`;
  const titulo = s.atraso > 0 ? (c.sem_cobranca ? 'Vencido, com juros' : 'A cobrar hoje') : s.atraso ? `Vence em ${data(s.desde)}` : 'Vence hoje';
  return `<section class="cartao conta ${s.faixa ? FAIXAS[s.faixa].cor : ''}"><div class="rl total"><span>${titulo}</span><b>${brl(s.cobrar)}</b></div>
    ${s.atraso > 0 ? `<p class="meta">Em aberto desde ${data(s.desde)} ${chip(s.faixa, `${s.atraso}d: `)}</p>` : ''}
    ${s.juros ? linha('Juros de 1% ao mês, já somados', s.juros) : ''}${s.credito ? linha('Crédito de devolução, já descontado', s.credito) : ''}${s.aVencer > 0 ? linha('Ainda vai vencer', s.aVencer) : s.aVencer < 0 ? linha('Devolução com data futura, ainda não descontada', -s.aVencer) : ''}
    ${s.atraso > 0 && s.cobrar >= 1 && !c.sem_cobranca && e.volta > api.hoje ? `<p class="meta">${e.promessa === e.volta ? `Prometeu pagar em ${data(e.promessa)}` : 'Já cobrado'}. ${volta() ? `Volta para Cobrar hoje ${e.promessa === e.volta ? 'nesse dia' : 'em ' + data(e.volta)}.` : 'Dívida antiga: não volta para Cobrar hoje, procure em Clientes.'}</p>` : ''}
    ${abertos(por(c.codigo).t)}</section>`;
}
function telaFicha(cod) {
  const c = D.clientes.find((x) => x.codigo === cod), { t, k } = por(cod), x = resumo(c), botao = zap(x);
  const contatos = [...k].sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
  return `<button type="button" class="btn" id="voltar">← Voltar</button><h2 tabindex="-1">${esc(c.nome)}</h2>
    <p class="meta">${esc(fone(c.telefone))} · código ${esc(c.codigo)}</p>
    <div class="ficha"><div>${conta(x)}${botao}</div>
    ${saber(x, t, k)}
    <form class="cartao" id="form"><h3>Registrar cobrança</h3>
      <div class="dupla"><label class="campo">Canal<select name="canal"><option value="whatsapp">WhatsApp</option><option value="telefone">Telefone</option><option value="pessoalmente">Pessoalmente</option><option value="email">E-mail</option></select></label>
      <label class="campo">Resultado<select name="resultado">${Object.entries(RESULTADOS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label></div>
      <label class="campo">Prometeu pagar em (só se prometeu)<input type="date" name="promessa_em" min="${api.hoje}" max="${+api.hoje.slice(0, 4) + 1}-12-31"></label>
      <label class="campo">Observação<textarea name="obs" rows="2" maxlength="1000"></textarea></label>
      <button type="submit" class="btn largo${botao.startsWith('<a') || c.sem_cobranca ? '' : ' principal'}">Salvar</button><div id="aviso" role="status"></div></form></div>
    <h3>Histórico de cobranças</h3>${contatos.length ? `<div class="cartao rolar"><table><tr><th>Data</th><th>Canal</th><th>Resultado</th><th>Promessa</th></tr>${contatos.map((x) => `<tr><td>${data(x.quando)}</td><td>${esc(rotuloCanal(x.canal))}</td><td>${esc(RESULTADOS[x.resultado])}</td><td>${esc(data(x.promessa_em))}</td></tr>${x.obs ? `<tr><td colspan="4" class="meta">${esc(x.obs)}</td></tr>` : ''}`).join('')}</table></div>` : '<p class="meta">Nenhuma.</p>'}
    <h3>Títulos</h3><div class="cartao rolar"><table><tr><th>Título</th><th>Vence</th><th>Valor</th><th>Pago em</th></tr>${[...t].sort((a, b) => b.vencimento.localeCompare(a.vencimento)).map((x) => `<tr><td>${esc(x.numero)}${x.valor < 0 ? ' (crédito)' : ''}</td><td>${data(x.vencimento)}</td><td>${brl(x.valor)}</td><td>${!x.pago_em && x.saiu_em ? `saiu do HighSoft até ${data(x.saiu_em)}` : data(x.pago_em)}</td></tr>`).join('')}</table></div>`;
}

let saindo = false;
function login(motivo = '') { // motivo: why the person has to sign in again (expired session)
  if (saindo) return;
  D = VAZIO(); indexar(); // shared computer: nothing of the ended session stays behind the sign-in form
  $('#nav').hidden = $('#dados').hidden = $('#atualizar').hidden = $('#sair').hidden = true; $('#quem').textContent = 'Contas a receber';
  $('#main').innerHTML = `<form class="cartao entrada" id="login"><img src="logo.png" alt="Talento Construção, Móveis e Decoração"><h2>Entre na Cobrança</h2><div id="msg" role="alert">${motivo ? `<p class="aviso atencao">${esc(motivo)}</p>` : ''}</div><label class="campo">E-mail<input name="email" type="email" autocomplete="username" required></label><label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" required></label><button type="submit" class="btn principal largo">Entrar</button></form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Entrando…';
    try { await api.entrar(f.get('email'), f.get('senha')); await iniciar(); } catch (err) { b.disabled = false; b.textContent = 'Entrar'; $('#msg').innerHTML = `<p class="aviso erro">${esc(err.message)}</p>`; }
  };
}
let rolagem = 0, daLista = false; // list scroll position, restored when coming back from a client; false = opened by address, there is nothing to go back to
function desenhar() {
  if (saindo || carregando || !D.config.dados_de) return; // nothing loaded: an empty list would read as "nobody to charge"
  $('#main').innerHTML = ficha ? telaFicha(ficha) : aba === 'hoje' ? telaHoje() : aba === 'resumo' ? telaResumo() : telaClientes();
  document.querySelectorAll('#nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.v === aba && !ficha ? 'page' : 'false'));
  $('#abrir-carga').classList.toggle('principal', velhos() > 0 && !ficha); // one red button per screen: on a client it is the WhatsApp one
  if ($('#busca')) { let t; $('#busca').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { busca = e.target.value; $('#lista').innerHTML = listaClientes(); }, 150); }; }
  if (ficha) {
    $('#voltar').onclick = () => daLista ? history.back() : location.replace('#');
    if ($('#zap')) $('#zap').onclick = () => { const f = $('#form'); f.canal.value = 'whatsapp'; f.resultado.value = 'sem_resposta'; dizer('info', 'Depois de enviar, ajuste o resultado e toque em Salvar.'); }; // back from WhatsApp, the contact form is ready and in sight
    $('#form').onsubmit = salvar;
  }
}
// One listener for every card and filter: lists are redrawn often.
$('#main').onclick = (e) => {
  const c = e.target.closest('[data-cod]');
  if (c) { rolagem = scrollY; daLista = true; location.hash = 'c=' + encodeURIComponent(c.dataset.cod); return; } // hash: phone Back returns to the list
  const f = e.target.closest('[data-f]');
  if (f) { filtro = f.dataset.f; document.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === filtro)); $('#lista').innerHTML = listaClientes(); }
};
const daHash = () => { const m = location.hash.match(/^#c=(.+)$/); const cod = m ? decodeURIComponent(m[1]) : null; return cod && D.clientes.some((x) => x.codigo === cod) ? cod : null; };
addEventListener('hashchange', () => { const antes = ficha; ficha = daHash(); desenhar(); scrollTo(0, ficha ? 0 : antes ? rolagem : 0); $('#main h2')?.focus({ preventScroll: true }); });
let salvando = false;
const dizer = (tipo, texto) => {
  if (!$('#aviso')) $('#main').insertAdjacentHTML('afterbegin', '<div id="aviso" role="status"></div>'); // the person already left the client's page
  const a = $('#aviso'); a.innerHTML = `<p class="aviso ${tipo}">${esc(texto)}</p>`; a.scrollIntoView({ block: 'nearest' }); // replaces, never piles up, and is always in sight
};
async function salvar(e) {
  e.preventDefault(); const form = e.target, b = form.querySelector('button');
  const f = Object.fromEntries(new FormData(form)), prometeu = f.resultado === 'prometeu';
  if (prometeu && !f.promessa_em) { dizer('erro', 'Informe a data que o cliente prometeu pagar.'); form.promessa_em.focus(); return; }
  const novo = { cliente: ficha, canal: f.canal, resultado: f.resultado, promessa_em: prometeu ? f.promessa_em : null, obs: f.obs.trim() || null };
  if (salvando) { dizer('info', 'Ainda salvando a cobrança anterior. Espere um instante e toque em Salvar de novo.'); return; }
  const saiu = () => ficha === novo.cliente ? '' : D.clientes.find((c) => c.codigo === novo.cliente)?.nome || 'Outro cliente'; // went to another screen before the answer came
  salvando = true; b.disabled = true; b.textContent = 'Salvando…'; $('#aviso').textContent = '';
  try {
    D.contatos.push(await api.registrarContato(novo)); K = agrupar(D.contatos); delete R[novo.cliente]; L = {};
    if (!ficha || !saiu()) { desenhar(); $('#main h2').focus({ preventScroll: true }); } // never wipe what is being typed for another client
    dizer('ok pulso', saiu() ? `${saiu()}: cobrança salva.` : 'Cobrança salva.');
  } catch (err) {
    b.disabled = false; b.textContent = 'Salvar'; dizer('erro', saiu() ? `${saiu()}: a cobrança não foi salva. ${err.message}` : err.message);
    if (!api.logado()) login('A cobrança não foi salva. ' + err.message);
  } finally { salvando = false; }
}
// Age of the data, on every screen: charging from an old report reaches people who already paid.
const velhos = () => dias(api.hoje, D.config.dados_de);
function idade() {
  const de = D.config.dados_de, n = velhos();
  $('#dados').className = n > 0 ? 'aviso atencao' : 'cartao'; $('#dados').hidden = false;
  $('#dados-texto').innerHTML = n > 0 ? `<b>Dados de ${data(de)}, ${n === 1 ? 'ontem' : `há ${n} dias`}.</b> Atualize antes de cobrar: quem já pagou ainda pode estar na lista.` : `<b>Dados de hoje, ${data(de)}.</b>`;
}
let carregando = false; // while it loads nothing else is drawn: whatever is typed or saved on the old screen would be lost
async function iniciar() {
  if (salvando) return;
  const r = $('#atualizar');
  $('#demo').hidden = api.ao_vivo || location.search.includes('gravar'); // ?gravar hides the preview banner for screen recording
  $('#quem').textContent = api.email() || 'Contas a receber'; $('#sair').hidden = !api.ao_vivo; r.hidden = false; r.disabled = true;
  carregando = true; $('#main').innerHTML = `<p class="meta" role="status">Carregando…</p>${'<div class="sk"></div>'.repeat(4)}`;
  try {
    const novos = await api.carregar(); carregando = false; if (saindo) return;
    D = novos; indexar(); ficha = daHash(); $('#nav').hidden = false; idade(); desenhar();
  } catch (err) {
    carregando = false; if (saindo) return;
    $('#main').innerHTML = `<div class="aviso erro" role="alert"><p>${esc(err.message)}</p><button type="button" class="btn" id="tentar">Tentar de novo</button></div>`; $('#tentar').onclick = iniciar;
    if (!api.logado()) login(err.message);
  } finally { r.disabled = false; }
}
document.querySelectorAll('#nav button').forEach((b) => { b.onclick = () => { aba = b.dataset.v; if (ficha) history.replaceState(null, '', location.pathname + location.search); ficha = null; desenhar(); scrollTo(0, 0); }; });
$('#atualizar').onclick = iniciar;
const virou = () => { if (new Date().toLocaleDateString('en-CA') !== api.hoje) location.reload(); }; // page left open overnight: new day, new list
addEventListener('focus', virou); setInterval(virou, 60000);

// ---- Atualizar dados: the HighSoft files are read on this computer, checked on screen, then saved ----
let carga = null, confirma = false;
const avisar = (html) => { $('#carga-aviso').innerHTML = html; };
const pedirOk = (v) => { confirma = v; $('#gravar').textContent = v ? 'Salvar mesmo assim' : 'Salvar'; $('#gravar').classList.toggle('principal', !v); }; // saving a doubtful report is never the red button
const zerar = () => { carga = null; pedirOk(false); avisar(''); $('#gravar').hidden = true; };
$('#abrir-carga').onclick = () => {
  zerar(); const ate = D.titulos.reduce((m, t) => t.pago_em > m ? t.pago_em : m, '');
  $('#pagos-ate').textContent = ate && `Pagos lançados até ${data(ate)}.`; $('#carga').showModal();
};
$('#fechar-carga').onclick = () => $('#carga').close();
$('#carga').oncancel = (e) => { if ($('#fechar-carga').disabled) e.preventDefault(); }; // Esc while saving would look like it was cancelled
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#fechar-carga').disabled) e.preventDefault(); }); // browsers let the second Esc through the line above
$('#arquivos').onchange = async (e) => {
  const arquivos = [...e.target.files]; if (!arquivos.length) return;
  zerar(); avisar('<p class="lendo">Lendo…</p>'); e.target.disabled = true;
  try {
    carga = await lerArquivos(arquivos);
    avisar(`<section class="cartao"><h3>Relatório de ${data(carga.data)}</h3><div class="rl"><span>Contas em aberto</span><b>${carga.abertos.length.toLocaleString('pt-BR')}</b></div>${linha('Total, sem cartão e Pix', carga.total)}${carga.pagos.length ? `<div class="rl"><span>Títulos pagos, até ${data(carga.pagosAte)}</span><b>${carga.pagos.length.toLocaleString('pt-BR')}</b></div>` : ''}</section>
      ${carga.data === api.hoje ? '' : '<p class="aviso atencao">Este relatório não é de hoje: quem pagou depois dele continua na lista.</p>'}`);
    $('#gravar').hidden = false; $('#gravar').focus();
  } catch (err) { avisar(`<p class="aviso erro">${esc(err.message)}</p>`); } finally { e.target.disabled = false; e.target.value = ''; }
};
$('#gravar').onclick = async () => {
  const b = $('#gravar'), travar = (v) => { b.disabled = $('#arquivos').disabled = $('#fechar-carga').disabled = v; }; travar(true); b.textContent = 'Salvando…';
  try {
    await api.importar(carga, confirma); await iniciar();
    b.textContent = 'Salvo ✓'; b.classList.add('salvo', 'pulso'); setTimeout(() => { $('#carga').close(); b.classList.remove('salvo', 'pulso'); }, 700);
  } catch (err) {
    pedirOk(Boolean(err.confirmar)); avisar(`<p class="aviso ${confirma ? 'atencao' : 'erro'}">${esc(err.message)}</p>`);
    if (!api.logado()) { $('#carga').close(); login('O relatório não foi salvo. ' + err.message); }
  } finally { travar(false); }
};
// Shared cashier computer: Sair clears the screen at once and reloads, so no pending answer can draw client data again.
$('#sair').onclick = async () => {
  saindo = true; $('#nav').hidden = $('#dados').hidden = $('#sair').hidden = $('#atualizar').hidden = true; $('#main').innerHTML = '<p class="meta" role="status">Saindo…</p>';
  await api.sair(); history.replaceState(null, '', location.pathname + location.search); location.reload();
};
api.logado() ? iniciar() : login();
