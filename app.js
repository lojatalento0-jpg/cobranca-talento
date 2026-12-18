import { api } from './api.js';
import { FAIXAS, perfil, situacao, reacao, listaDoDia, promessas, melhorCanal, melhorDia, soPagaDepoisDeCobrar, sugestao, resumoGeral, rotuloCanal, agrupar } from './logica.js';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (iso) => !iso ? '—' : iso.length > 10 ? new Date(iso).toLocaleDateString('pt-BR') : iso.split('-').reverse().join('/');
const RESULTADOS = { sem_resposta: 'Sem resposta', respondeu: 'Respondeu', prometeu: 'Prometeu pagar', pagou: 'Pagou', recusou: 'Recusou' };
let D = { clientes: [], titulos: [], contatos: [] }, aba = 'hoje', filtro = '', busca = '', ficha = null;
let T = new Map(), K = new Map(), R = {}; // titles/contacts by client; per-client summary cache
const MAX = 150; // cards drawn at once; the rest is reached by search
const indexar = () => { T = agrupar(D.titulos); K = agrupar(D.contatos); R = {}; };

const chip = (faixa, prefixo = '') => faixa ? `<span class="chip ${FAIXAS[faixa].cor}">${prefixo}${FAIXAS[faixa].rotulo}</span>` : '';
const por = (cod) => ({ t: T.get(cod) || [], k: K.get(cod) || [] });

function resumo(c) {
  if (R[c.codigo]) return R[c.codigo];
  const { t, k } = por(c.codigo), s = situacao(t, api.hoje), p = perfil(t), r = reacao(k);
  return (R[c.codigo] = { c, s, p, r });
}
const cartoes = (lista) => lista.slice(0, MAX).map(cartao).join('') + (lista.length > MAX ? `<p class="mini">Mostrando ${MAX} de ${lista.length}. Use a busca em Clientes para achar os outros.</p>` : '');
function cartao({ c, s, p, r }) {
  const cor = s.faixa ? FAIXAS[s.faixa].cor : p ? FAIXAS[p.faixa].cor : '';
  return `<button class="cartao ${cor}" data-cod="${esc(c.codigo)}"><span class="linha"><strong>${esc(c.nome)}</strong><span class="valor">${s.qtd ? brl(s.aberto) : '—'}</span></span>
    <span class="mini">${p ? chip(p.faixa, 'Costuma pagar: ') : '<span class="chip">Sem histórico</span>'}${s.faixa ? chip(s.faixa, `Hoje ${s.atraso}d: `) : ''}${r.ultimo ? `Último contato: ${data(r.ultimo.quando)} (${RESULTADOS[r.ultimo.resultado]})` : 'Nunca cobrado'}</span></button>`;
}

function telaHoje() {
  const lista = listaDoDia(D.clientes, D.titulos, D.contatos, api.hoje).map((x) => resumo(x.cliente));
  return `<h1>Cobrar hoje</h1><p class="sub">${lista.length} clientes em atraso, sem promessa pendente, do mais atrasado ao menos.</p>${cartoes(lista) || '<p>Ninguém para cobrar hoje.</p>'}`;
}
function listaClientes() {
  const faixaCli = (x) => x.s.faixa || x.p?.faixa || '';
  const q = busca.trim().toLowerCase();
  const vis = D.clientes.filter((c) => !q || c.nome.toLowerCase().includes(q) || c.codigo === q).map(resumo).filter((x) => !filtro || faixaCli(x) === filtro);
  return cartoes(vis) || '<p>Nenhum cliente encontrado.</p>';
}
function telaClientes() {
  const filtros = [['', 'Todos'], ...Object.entries(FAIXAS).map(([k, v]) => [k, v.rotulo])];
  return `<h1>Clientes</h1><p class="sub">Cor = como está hoje; se está em dia, como costuma pagar.</p>
    <input id="busca" class="busca" type="search" placeholder="Buscar por nome ou código" aria-label="Buscar cliente" value="${esc(busca)}">
    <div class="filtros" role="group" aria-label="Faixa">${filtros.map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${filtro === k}">${l}</button>`).join('')}</div>
    <div id="lista">${listaClientes()}</div>`;
}
const ligarCartoes = () => document.querySelectorAll('[data-cod]').forEach((b) => { b.onclick = () => { ficha = b.dataset.cod; desenhar(); scrollTo(0, 0); }; });
function aprendeu(t, k, s, p) {
  const pr = promessas(k, t, api.hoje), canal = melhorCanal(k), dia = melhorDia(k), sug = sugestao({ s, p, pr, k });
  return `<section class="aprendeu"><h2>O que o app aprendeu</h2>
    <div class="sugestao"><strong>Próxima ação: ${esc(sug.acao)}</strong><span class="mini">Motivo: ${esc(sug.motivo)}</span>${sug.poucosDados ? '<span class="chip">Poucos dados ainda</span>' : ''}</div>
    <ul><li>Promessas: ${pr.feitas ? `cumpriu ${pr.cumpridas} de ${pr.feitas}${pr.quebradas ? `, quebrou ${pr.quebradas}` : ''}${pr.pendentes ? `, ${pr.pendentes} a vencer` : ''}` : 'nenhuma registrada'}</li>
    <li>Canal que mais responde: ${canal ? `${rotuloCanal(canal.canal)} (${canal.ok} de ${canal.n})` : 'ainda sem dados'}</li>
    <li>Melhor dia para cobrar: ${dia ? `${dia.dia} (${dia.n} de ${dia.de} respostas)` : 'ainda sem dados'}</li>
    ${soPagaDepoisDeCobrar(t, k) ? '<li>Costuma pagar só depois de ser cobrado</li>' : ''}</ul></section>`;
}
function telaResumo() {
  const g = resumoGeral(D.clientes, D.titulos, D.contatos, api.hoje);
  const faixas = [['no_prazo', 'No prazo', 'verde'], ['ate7', 'Até 7 dias de atraso', 'amarelo'], ['de8a30', '8 a 30 dias de atraso', 'laranja'], ['mais30', 'Mais de 30 dias de atraso', 'vermelho']];
  const linha = (rot, v, cor = '') => `<div class="rl"><span>${cor ? `<i class="ponto ${cor}"></i>` : ''}${rot}</span><b>${brl(v)}</b></div>`;
  const total = Object.values(g.porFaixa).reduce((s, x) => s + x.valor, 0);
  const lista = (titulo, nota, itens) => `<h2>${titulo} (${itens.length})</h2>${nota ? `<p class="sub">${nota}</p>` : ''}${cartoes(itens.map(resumo)) || '<p class="mini">Ninguém.</p>'}`;
  return `<h1>Resumo</h1><p class="sub">Quadro geral da cobrança, hoje.</p>
    <div class="grade"><div class="bloco"><h2>A receber</h2>${faixas.map(([k, r, c]) => linha(r, g.porFaixa[k]?.valor || 0, c)).join('')}<div class="rl total"><span>Total</span><b>${brl(total)}</b></div></div>
    <div class="bloco"><h2>Vencimentos e entradas</h2>${linha('Vence hoje', g.venceHoje)}${linha('Vence nos próximos 7 dias', g.proximos7)}${linha('Recebido nos últimos 7 dias', g.recebido7)}${linha('Recebido nos últimos 30 dias', g.recebido30)}</div></div>
    ${lista('Promessas não cumpridas', 'Prometeram pagar, passou o prazo e ainda devem.', g.quebradas)}
    ${lista('Estão piorando', 'Costumavam pagar em dia e passaram de 7 dias de atraso.', g.piorando)}
    <h2>Maiores devedores em atraso (${g.maiores.length})</h2>${g.maiores.map(({ c, valor }) => cartao(resumo(c)).replace('<span class="mini">', `<span class="mini">Em atraso: <b>${brl(valor)}</b> · `)).join('') || '<p class="mini">Ninguém.</p>'}`;
}
function telaFicha(cod) {
  const c = D.clientes.find((x) => x.codigo === cod), { t, k } = por(cod), { s, p, r } = resumo(c);
  const contatos = [...k].sort((a, b) => b.quando.localeCompare(a.quando));
  return `<button class="voltar" id="voltar">← Voltar</button><h1>${esc(c.nome)}</h1>
    <p class="sub">${esc(c.telefone || 'sem telefone')} · código ${esc(c.codigo)}</p>
    <p>${p ? chip(p.faixa, 'Costuma pagar: ') + `<span class="mini">${p.n} título(s) pagos, mediana ${p.mediana}d</span>` : '<span class="chip">Sem histórico de pagamento</span>'}</p>
    <p>${s.qtd ? `Em aberto: <b>${brl(s.aberto)}</b> (${s.qtd} título(s)), maior atraso ${Math.max(s.atraso, 0)}d ${chip(s.faixa)}` : 'Nada em aberto.'}</p>
    <p class="mini">Reação às cobranças: ${r.total ? `${r.total} contato(s), respondeu em ${Math.round(r.respondeu * 100)}%; ` + Object.entries(r.por).map(([x, n]) => `${RESULTADOS[x]}: ${n}`).join(', ') : 'ainda sem cobranças registradas.'}</p>
    ${aprendeu(t, k, s, p)}
    <form class="contato" id="form"><strong>Registrar cobrança</strong>
      <label>Canal<select name="canal"><option value="whatsapp">WhatsApp</option><option value="telefone">Telefone</option><option value="pessoalmente">Pessoalmente</option><option value="email">E-mail</option></select></label>
      <label>Resultado<select name="resultado">${Object.entries(RESULTADOS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label>Prometeu pagar em<input type="date" name="promessa_em"></label>
      <label>Observação<textarea name="obs" rows="2" maxlength="1000"></textarea></label>
      <button type="submit">Salvar</button></form>
    <h2>Histórico de cobranças</h2>${contatos.length ? `<table><tr><th>Data</th><th>Canal</th><th>Resultado</th><th>Promessa</th></tr>${contatos.map((x) => `<tr><td>${data(x.quando)}</td><td>${esc(x.canal)}</td><td>${RESULTADOS[x.resultado]}</td><td>${data(x.promessa_em)}</td></tr>`).join('')}</table>` : '<p class="mini">Nenhuma.</p>'}
    <h2>Títulos</h2><table><tr><th>Título</th><th>Vence</th><th>Valor</th><th>Pago em</th></tr>${[...t].sort((a, b) => b.vencimento.localeCompare(a.vencimento)).map((x) => `<tr><td>${esc(x.numero)}</td><td>${data(x.vencimento)}</td><td>${brl(x.valor)}</td><td>${data(x.pago_em)}</td></tr>`).join('')}</table>`;
}

function login() {
  $('.abas').hidden = true; // tabs only after login
  $('#main').innerHTML = `<form class="login" id="login"><h1>Entrar</h1><input name="email" type="email" placeholder="E-mail" required><input name="senha" type="password" placeholder="Senha" required><button>Entrar</button><div id="msg"></div></form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    try { await api.entrar(f.get('email'), f.get('senha')); await iniciar(); } catch (err) { $('#msg').innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}
function desenhar() {
  $('#main').innerHTML = ficha ? telaFicha(ficha) : aba === 'hoje' ? telaHoje() : aba === 'resumo' ? telaResumo() : telaClientes();
  document.querySelectorAll('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.v === aba && !ficha));
  ligarCartoes();
  if ($('#busca')) $('#busca').oninput = (e) => { busca = e.target.value; $('#lista').innerHTML = listaClientes(); ligarCartoes(); };
  document.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { filtro = b.dataset.f; desenhar(); }; });
  if (ficha) {
    $('#voltar').onclick = () => { ficha = null; desenhar(); };
    $('#form').onsubmit = async (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      const novo = { cliente: ficha, canal: f.canal, resultado: f.resultado, promessa_em: f.promessa_em || null, obs: f.obs || null };
      try { D.contatos.push(await api.registrarContato(novo)); K = agrupar(D.contatos); delete R[ficha]; desenhar(); } catch (err) { e.target.insertAdjacentHTML('beforeend', `<div class="erro">${esc(err.message)}</div>`); }
    };
  }
}
async function iniciar() {
  $('.abas').hidden = false;
  const gravar = location.search.includes('gravar'); // ?gravar hides the preview banner for screen recording
  $('#modo').textContent = api.ao_vivo || gravar ? '' : 'prévia'; $('#demo').hidden = api.ao_vivo || gravar; $('#atualizar').hidden = false; $('#sair').hidden = !api.ao_vivo;
  try { D = await api.carregar(); indexar(); desenhar(); } catch (err) { $('#main').innerHTML = `<div class="erro">${esc(err.message)}</div>`; if (!api.logado()) login(); }
}
document.querySelectorAll('.abas button').forEach((b) => { b.onclick = () => { aba = b.dataset.v; ficha = null; desenhar(); }; });
$('#atualizar').onclick = iniciar;
// Shared cashier computer: logging out clears the stored session.
$('#sair').onclick = () => { api.sair(); D = { clientes: [], titulos: [], contatos: [] }; ficha = null; $('#sair').hidden = $('#atualizar').hidden = true; login(); };
api.logado() ? iniciar() : login();
