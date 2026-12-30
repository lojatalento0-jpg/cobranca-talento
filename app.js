import { api } from './api.js?v=25'; // same ?v= on every file: bump all together on publish
import { FAIXAS, FORA, perfil, situacao, reacao, vencemHoje, listaDoDia, espera, promessas, melhorCanal, melhorDia, soPagaDepoisDeCobrar, sugestao, resumoGeral, rotuloCanal, agrupar, dias, JANELA, PAUSA, mensagemWhats, soVenceHoje, WHATS, aniversariantes, quandoFoi, mensagemNiver, mesesFaltando, mesesIncompletos, MOTIVOS, centavos, comAcrescimo, ACRESCIMO, chaveDe, fecharValor, acharCodigo, TETO_VALOR } from './logica.js?v=25';
import { lerArquivos, lerAniversarios, lerListaValor } from './carga.js?v=25';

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
const mes = (m) => new Date(2000, m - 1).toLocaleDateString('pt-BR', { month: 'long' });
const RESULTADOS = { sem_resposta: 'Sem resposta', respondeu: 'Respondeu', prometeu: 'Prometeu pagar', pagou: 'Pagou', recusou: 'Recusou' };
const linha = (rot, v, cor = '') => `<div class="rl"><span>${cor ? `<i class="ponto ${cor}"></i>` : ''}${rot}</span><b>${brl(v)}</b></div>`;
const VAZIO = () => ({ clientes: [], titulos: [], contatos: [], aniversariantes: [], parabens: [], tirados: [], falhas: [], lista: '', produtos: [], config: {} });
let D = VAZIO(), aba = 'hoje', filtro = '', busca = '', ficha = null;
let T = new Map(), K = new Map(), R = {}; // titles/contacts by client; per-client summary cache
const MAX = 150; // cards drawn at once; the rest is reached by search
let textos = {}; // birthday messages edited on screen, kept while the list is redrawn
let L = {}; // whole-list results (Cobrar hoje, Atrasadas, Resumo): recomputed only when data changes, not on every tab switch
const indexar = () => { D.clientes.forEach((c) => { c.sem_cobranca ||= FORA.test(c.nome); }); T = agrupar(D.titulos); K = agrupar(D.contatos); R = {}; L = {}; };

const chip = (faixa, prefixo = '') => faixa ? `<span class="chip ${FAIXAS[faixa].cor}">${prefixo}${FAIXAS[faixa].rotulo}</span>` : '';
const por = (cod) => ({ t: T.get(cod) || [], k: K.get(cod) || [] });

function resumo(c) {
  if (R[c.codigo]) return R[c.codigo];
  const { t, k } = por(c.codigo), s = situacao(t, api.hoje), p = perfil(t), r = reacao(k);
  return (R[c.codigo] = { c, s, p, r, e: espera(k) });
}
const cartoes = (lista, soHoje) => lista.slice(0, MAX).map((x) => cartao(x, soHoje)).join('') + (lista.length > MAX ? `<p class="meta">Mostrando ${MAX} de ${lista.length}. Use a busca em Clientes para achar os outros.</p>` : '');
function cartao({ c, s, p, r, e }, soHoje) { // soHoje: the amount is only what is due today; older debts are a note
  const antes = Math.round((s.cobrar - s.venceHoje) * 100) / 100;
  const cor = s.faixa ? FAIXAS[s.faixa].cor : p ? FAIXAS[p.faixa].cor : '';
  return `<button type="button" class="cartao cli ${cor}" data-cod="${esc(c.codigo)}"><span class="linha"><strong>${esc(c.nome)}</strong><span class="valor">${soHoje ? brl(s.venceHoje) : s.qtd ? brl(s.atraso > 0 || s.desde && s.cobrar > s.aberto + s.juros ? s.cobrar : s.aberto + s.juros) : '—'}</span></span>
    <span class="etiquetas">${e.promessa === api.hoje ? '<span class="chip promessa">Prometeu pagar hoje</span>' : ''}${p ? chip(p.faixa, 'Costuma pagar: ') : '<span class="chip">Sem histórico</span>'}${soHoje ? antes >= 1 ? `<span class="chip">Também tem atrasado: ${brl(antes)}</span>` : '' : s.faixa ? chip(s.faixa, `Hoje ${s.atraso}d: `) : ''}<span>${r.ultimo ? `Último contato: ${data(r.ultimo.quando)} (${RESULTADOS[r.ultimo.resultado]})` : 'Nunca cobrado'}</span></span></button>`;
}

// Numbers of the list, on the right of the title. Empty ones are not drawn.
const numeros = (...l) => `<dl class="numeros">${l.filter(Boolean).map(([n, r]) => `<div><dt>${r}</dt><dd>${n}</dd></div>`).join('')}</dl>`;
function telaHoje() {
  const { lista, esperando } = (L.hoje ||= vencemHoje(D.clientes, D.titulos, D.contatos, api.hoje)), total = lista.reduce((v, x) => v + x.venceHoje, 0);
  return `<div class="cabeca"><div><h2 tabindex="-1">Cobrar hoje</h2><p class="meta">Só notinhas que vencem hoje, ${data(api.hoje)}.${esperando ? ' Fora da lista: já cobrado hoje ou com pagamento prometido para outro dia.' : ''}</p></div>
    ${numeros([lista.length, lista.length === 1 ? 'cliente' : 'clientes'], lista.length && [brl(total), 'vence hoje'], esperando && [esperando, 'fora da lista'])}</div>
    <div class="lista">${cartoes(lista.map((x) => resumo(x.cliente)), true) || '<p class="vazio">Nenhuma notinha para cobrar hoje. As vencidas estão em Atrasadas.</p>'}</div>`;
}
function telaAtrasadas() {
  const { lista, esperando } = (L.atrasadas ||= listaDoDia(D.clientes, D.titulos, D.contatos, api.hoje));
  return `<div class="cabeca"><div><h2 tabindex="-1">Atrasadas</h2><p class="meta">Atraso de até ${JANELA} dias, do mais atrasado ao menos. Valor de hoje, com juros e com os créditos descontados.${esperando ? ` Fora da lista por enquanto: cobrança há menos de ${PAUSA} dias ou pagamento prometido.` : ''} Dívidas mais antigas estão no Resumo.</p></div>
    ${numeros([lista.length, 'na lista'], esperando && [esperando, 'fora da lista'])}</div>
    <div class="lista">${cartoes(lista.map((x) => resumo(x.cliente))) || '<p class="vazio">Ninguém com atraso para cobrar agora.</p>'}</div>`;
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
    <div class="cartao barra"><label class="campo">Buscar cliente<input id="busca" type="search" placeholder="Nome ou código" value="${esc(busca)}"></label>
    <div class="filtros" role="group" aria-label="Faixa">${filtros.map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${filtro === k}">${k ? `<i class="ponto ${FAIXAS[k].cor}"></i>` : ''}${l}</button>`).join('')}</div></div>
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
    <section class="cartao"><h3>Dívidas antigas</h3><p class="meta">Clientes cujo atraso passa de ${JANELA} dias. Ficam fora de Atrasadas: procure em Clientes.</p>${linha(`${g.antigas.qtd} clientes`, g.antigas.valor, 'vermelho')}</section></div>
    ${lista('Promessas não cumpridas', 'Prometeram pagar, passou o prazo e ainda devem.', g.quebradas)}
    ${lista('Estão piorando', 'Costumavam pagar em dia e passaram de 7 dias de atraso.', g.piorando)}
    ${lista('Maiores devedores em atraso', 'Valor vencido, já com juros até hoje.', g.maiores)}`;
}
const fone = (n) => { const m = String(n || '').match(/^55(\d\d)(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n || 'sem telefone'; };
const linkZap = (tel, msg) => `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
function zap({ c, s, e }) {
  if (c.sem_cobranca) return '<p class="aviso atencao"><b>Não cobrar.</b> Está com o escritório, faleceu, ou foi pedido para não cobrar.</p>';
  const soHoje = soVenceHoje(s, e, api.hoje), msg = mensagemWhats(c.nome, s, D.config.pix, e.promessa === api.hoje, soHoje);
  if (!msg) return '';
  if (!WHATS.test(c.telefone || '')) return '<p class="meta">Sem WhatsApp cadastrado na Carteira.</p>';
  return `<a class="btn principal largo" id="zap" href="${linkZap(c.telefone, msg)}" target="_blank" rel="noopener noreferrer">${soHoje ? 'Lembrar do que vence hoje' : 'Cobrar pelo WhatsApp'}</a>${soHoje ? `<p class="meta">A mensagem pede só ${brl(s.venceHoje)}, que vence hoje. O atrasado ${e.promessa === e.volta ? `tem pagamento prometido para ${data(e.promessa)}` : `está na pausa depois da última cobrança e volta a ser pedido em ${data(e.volta)}`}.</p>` : ''}`;
}
// Each open title under the total, oldest first, without interest: the sum is what HighSoft shows.
function abertos(t) {
  const l = t.filter((x) => !x.pago_em && !x.saiu_em).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  if (!l.length) return '';
  const n = l.filter((x) => x.valor > 0).length, total = Math.round(l.reduce((v, x) => v + x.valor, 0) * 100) / 100 + 0;
  const quando = (x) => { const d = dias(api.hoje, x.vencimento); return x.valor < 0 ? `Crédito de devolução de ${data(x.vencimento)}` : d > 0 ? `Venceu ${data(x.vencimento)}, há ${d} ${d === 1 ? 'dia' : 'dias'}` : d ? `Vence ${data(x.vencimento)}` : 'Vence hoje'; };
  return `<section class="cartao titulos"><div class="rl cab"><span>Em aberto, sem juros (${n} ${n === 1 ? 'título' : 'títulos'})</span><b>${brl(total)}</b></div>${l.map((x) => `<div class="rl"><span>${quando(x)}<small>Título ${esc(x.numero)}</small></span><b>${brl(x.valor)}</b></div>`).join('')}</section>`;
}
function conta({ c, s, e }) {
  const volta = () => { const { t, k } = por(c.codigo); return listaDoDia([c], t, k, e.volta).lista.length; }; // a debt past the window never comes back to the list
  const saldo = Math.round((s.aberto + s.juros) * 100) / 100;
  if (!s.desde) return `<section class="cartao conta"><p>${saldo < 0 ? `Tem ${brl(-saldo)} de crédito na loja.` : saldo > 0 ? `Nada vencido: o crédito cobriu. Ainda vai vencer ${brl(saldo)}.` : 'Nada em aberto.'}</p></section>`;
  const titulo = s.atraso > 0 ? (c.sem_cobranca ? 'Vencido, com juros' : soVenceHoje(s, e, api.hoje) ? 'Total com o atrasado' : 'A cobrar hoje') : s.atraso ? `Vence em ${data(s.desde)}` : 'Vence hoje';
  const cobrado = (s.atraso > 0 || s.venceHoje >= 1) && s.cobrar >= 1 && !c.sem_cobranca && e.volta > api.hoje;
  return `<section class="cartao conta ${s.faixa ? FAIXAS[s.faixa].cor : ''}"><div class="rl total"><span>${titulo}</span><b>${brl(s.cobrar)}</b></div>
    ${s.atraso > 0 ? `<p class="meta">Em aberto desde ${data(s.desde)} ${chip(s.faixa, `${s.atraso}d: `)}</p>` : ''}
    ${s.atraso > 0 && s.venceHoje ? linha('Desse valor, vence hoje', s.venceHoje) : ''}${s.juros ? linha('Juros de 1% ao mês, já somados', s.juros) : ''}${s.credito ? linha('Crédito de devolução, já descontado', s.credito) : ''}${s.aVencer > 0 ? linha('Ainda vai vencer', s.aVencer) : s.aVencer < 0 ? linha('Devolução com data futura, ainda não descontada', -s.aVencer) : ''}
    ${cobrado ? `<p class="meta">${e.promessa === e.volta ? `Prometeu pagar em ${data(e.promessa)}` : 'Já cobrado'}. ${volta() ? `Volta para Atrasadas ${e.promessa === e.volta ? 'nesse dia' : 'em ' + data(e.volta)}.` : 'Dívida antiga: não volta para Atrasadas, procure em Clientes.'}</p>` : ''}</section>`;
}
function telaFicha(cod) {
  const c = D.clientes.find((x) => x.codigo === cod), { t, k } = por(cod), x = resumo(c), botao = zap(x);
  const contatos = [...k].sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
  return `<div class="cabeca cliente"><button type="button" class="btn" id="voltar">← Voltar</button><div><h2 tabindex="-1">${esc(c.nome)}</h2>
    <p class="meta">${esc(fone(c.telefone))} · código ${esc(c.codigo)}</p></div></div>
    <div class="ficha"><div>${conta(x)}${botao}
    <form class="cartao" id="form"><h3>Registrar cobrança</h3>
      <div class="dupla"><label class="campo">Canal<select name="canal"><option value="whatsapp">WhatsApp</option><option value="telefone">Telefone</option><option value="pessoalmente">Pessoalmente</option><option value="email">E-mail</option></select></label>
      <label class="campo">Resultado<select name="resultado">${Object.entries(RESULTADOS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label></div>
      <label class="campo">Prometeu pagar em (só se prometeu)<input type="date" name="promessa_em" min="${api.hoje}" max="${+api.hoje.slice(0, 4) + 1}-12-31"></label>
      <label class="campo">Observação<textarea name="obs" rows="2" maxlength="1000"></textarea></label>
      <button type="submit" class="btn largo${botao.startsWith('<a') || c.sem_cobranca ? '' : ' principal'}">Salvar</button><div id="aviso" role="status"></div></form></div>
    <div>${saber(x, t, k)}${abertos(t)}</div></div>
    <div class="ficha tabelas"><section><h3>Histórico de cobranças</h3>${contatos.length ? `<div class="cartao rolar"><table><tr><th>Data</th><th>Canal</th><th>Resultado</th><th>Promessa</th></tr>${contatos.map((x) => `<tr><td>${data(x.quando)}</td><td>${esc(rotuloCanal(x.canal))}</td><td>${esc(RESULTADOS[x.resultado])}</td><td>${esc(data(x.promessa_em))}</td></tr>${x.obs ? `<tr><td colspan="4" class="meta">${esc(x.obs)}</td></tr>` : ''}`).join('')}</table></div>` : '<p class="meta">Nenhuma.</p>'}</section>
    <section><h3>Títulos</h3><div class="cartao rolar"><table><tr><th>Título</th><th>Vence</th><th>Valor</th><th>Pago em</th></tr>${[...t].sort((a, b) => b.vencimento.localeCompare(a.vencimento)).map((x) => `<tr><td>${esc(x.numero)}${x.valor < 0 ? ' (crédito)' : ''}</td><td>${data(x.vencimento)}</td><td>${brl(x.valor)}</td><td>${!x.pago_em && x.saiu_em ? `saiu do HighSoft até ${data(x.saiu_em)}` : data(x.pago_em)}</td></tr>`).join('')}</table></div></section></div>`;
}

// Birthdays: no amounts and no link to the client's page, which shows the debt.
function telaNiver() {
  const faltam = mesesFaltando(D.aniversariantes, api.hoje).map(mes).join(' e ');
  const titulo = `<div class="cabeca"><h2 tabindex="-1">Aniversários</h2><button type="button" class="btn" data-carregar>Carregar aniversários</button></div>${faltam ? `<p class="aviso atencao">Os aniversários de <b>${faltam}</b> ainda não foram carregados.</p>` : ''}`;
  if (!D.aniversariantes.length) return titulo;
  const g = (L.niver ||= aniversariantes(D.aniversariantes, D.clientes, D.parabens, D.tirados, D.falhas, api.hoje));
  const quando = (x) => x.atras ? `Foi ${quandoFoi(x)}, ${data(x.dia)}` : 'Hoje';
  const nomes = (rot, nota, l, volta) => l.length ? `<h3>${rot} (${l.length})</h3>${nota ? `<p class="meta">${nota}</p>` : ''}<div class="cartao">${l.map((x) => `<div class="rl"><span>${esc(x.nome)}<small>código ${esc(x.codigo)}</small></span>${volta ? `<button type="button" class="btn" data-acao="voltar" data-cod-niver="${esc(x.codigo)}" aria-label="Voltar para a lista: ${esc(x.nome)}">Voltar para a lista</button>` : `<span class="meta">${quando(x)}</span>`}</div>`).join('')}</div>` : '';
  const falhas = g.falhas.length ? `<h3>Não consegui enviar (${g.falhas.length})</h3><p class="meta">Número errado: corrija no HighSoft e carregue o relatório de novo, que a pessoa volta para a lista. Sem contato: ela volta no próximo aniversário.</p><div class="cartao">${g.falhas.map((x) => `<div class="rl"><span>${esc(x.nome)}<small>${MOTIVOS[x.motivo]} · ${esc(fone(x.telefone || x.ruim))} · código ${esc(x.codigo)}</small></span><button type="button" class="btn" data-acao="tentar" data-cod-niver="${esc(x.codigo)}" aria-label="Tentar de novo: ${esc(x.nome)}">Tentar de novo</button></div>`).join('')}</div>` : '';
  return `${titulo}<p class="meta"><b>${g.enviar.length} para enviar.</b> A mensagem abre pronta no WhatsApp: confira e envie. Para mudar antes, toque em Ver mensagem. Depois, toque em Marcar como enviada. Se não der certo, diga o motivo em Não consegui enviar.</p>
    ${g.fora ? `<p class="meta">Fora da lista: ${g.fora} (falecido, com o escritório ou pediu para não receber mensagem).</p>` : ''}
    <div class="lista">${g.enviar.map((x) => { const msg = textos[x.codigo] ?? mensagemNiver(x); return `<section class="cartao niver ${x.atras ? 'amarelo' : 'verde'}" data-niver="${esc(x.codigo)}"><div class="nome"><h3>${esc(x.nome)}</h3><p class="meta"><span class="chip ${x.atras ? 'amarelo' : 'verde'}">${quando(x)}</span> ${esc(fone(x.telefone))}</p></div>
      ${x.outro ? `<p class="aviso atencao">Confira o número: no relatório do HighSoft está ${esc(fone(x.outro))}.</p>` : x.conferir ? '<p class="aviso atencao">Confira o número: no cadastro faltava o DDD ou o 9.</p>' : ''}
      <div class="acoes"><a class="btn" href="${esc(linkZap(x.telefone, msg))}" target="_blank" rel="noopener noreferrer" aria-label="Abrir o WhatsApp de ${esc(x.nome)}">Abrir no WhatsApp</a><button type="button" class="btn" data-acao="enviada" data-cod-niver="${esc(x.codigo)}" aria-label="Marcar como enviada: ${esc(x.nome)}">Marcar como enviada</button></div>
      <details${x.codigo in textos ? ' open' : ''}><summary>Ver mensagem</summary><label class="campo">Mensagem<textarea rows="7" maxlength="1000">${esc(msg)}</textarea></label></details>
      <details><summary>Não consegui enviar</summary><div class="acoes">${Object.entries(MOTIVOS).map(([m, r]) => `<button type="button" class="btn" data-acao="falha" data-motivo="${m}" data-cod-niver="${esc(x.codigo)}" aria-label="${r}: ${esc(x.nome)}">${r}</button>`).join('')}<button type="button" class="btn" data-acao="tirar" data-cod-niver="${esc(x.codigo)}" aria-label="Não enviar mais para esta pessoa: ${esc(x.nome)}">Não enviar mais para esta pessoa</button></div></details></section>`; }).join('') || '<p class="vazio">Nenhuma mensagem para enviar agora.</p>'}</div>
    ${falhas}${nomes('Sem WhatsApp', 'Fazem aniversário, mas não têm número de WhatsApp no cadastro.', g.semWhats)}${nomes('Já enviadas', '', g.enviadas)}${nomes('Tirados da lista', 'Não aparecem mais para enviar, nem nos próximos anos.', g.tirados, true)}`;
}
// Fechar valor: the person types an amount and gets products of the list that add up to it.
let base = '', valor = '', combinacao = null, vistas = new Set(); // typed amount and last answer, kept when switching tabs
const reais = (c) => brl(c / 100);
const combinar = (itens, titulo, total) => `<section class="cartao combina"><div class="linha"><h3>${titulo}</h3><span class="valor">${reais(total)}</span></div>${itens.map((x) => `<div class="rl"><span><strong>${x.usar} × ${esc(x.descricao)}</strong><strong class="codigo">Código ${esc(x.codigo)}</strong><small>${reais(x.preco)} cada · ${x.quantidade} na lista</small></span><b>${reais(x.preco * x.usar)}</b></div>`).join('')}</section>`;
function respostaFechar() {
  const r = combinacao; if (!r) return '';
  if (r.erro) return `<p class="aviso erro">${r.erro}</p>`;
  if (r.exatas.length) return `<p class="aviso ok"><b>${r.exatas.length === 1 ? 'Achei 1 combinação' : `Achei ${r.exatas.length} combinações`} de ${reais(r.alvo)}.</b></p>${r.exatas.map((c, i) => combinar(c, `Opção ${i + 1}`, r.alvo)).join('')}${r.fim ? '<p class="aviso info">Não achei outras combinações além das que já apareceram.</p>' : '<button type="button" class="btn largo" data-outras>Buscar outras combinações</button>'}`;
  const nada = r.completo ? `Nenhuma combinação da lista dá exatamente ${reais(r.alvo)}.` : `Não achei ${reais(r.alvo)} no tempo da busca. Tente buscar de novo.`;
  if (!r.perto) return `<p class="aviso atencao">${nada}</p>`;
  const d = r.perto.total - r.alvo;
  return `<p class="aviso atencao"><b>${nada}</b> A mais próxima que achei ${d > 0 ? 'passa' : 'fica'} ${reais(Math.abs(d))}${d > 0 ? '' : ' abaixo'}.</p>${combinar(r.perto.itens, 'Mais próxima', r.perto.total)}`;
}
let codigoDep = ''; // code looked up in warehouse 002 (every line of the list comes from it), kept when switching tabs
function respostaDeposito() {
  if (!codigoDep) return '';
  const p = acharCodigo(D.produtos, codigoDep);
  return p ? `<p class="aviso ok"><b>Tem ${p.quantidade.toLocaleString('pt-BR')} no depósito 002.</b><br><b>${esc(p.descricao)}</b><br>Código ${esc(p.codigo)} · ${brl(p.preco)} cada</p>`
    : `<p class="aviso atencao"><b>O código ${esc(codigoDep)} não está na lista do depósito 002.</b> Isso não quer dizer que falta no depósito hoje: o produto pode ter sido cadastrado depois desta lista, ou estar nela sem quantidade ou sem preço. Confira o número e veja o estoque de hoje no HighSoft.</p>`;
}
const diferenca = () => { const c = centavos(base); return c === null ? '—' : reais(comAcrescimo(c) - c); };
const contaAcrescimo = () => { const c = centavos(base); return c === null ? (base.trim() ? 'Confira o valor' : '—') : reais(comAcrescimo(c)); };
function telaFechar() {
  const n = D.produtos.length;
  return `<h2 tabindex="-1">Fechar valor</h2>
    <div class="lado">${n ? `<form id="form-deposito" class="cartao deposito"><h3>Tem no depósito 002?</h3><div class="consulta"><label class="campo">Código do produto<input id="codigo-dep" autocomplete="off" maxlength="20" placeholder="5238" value="${esc(codigoDep)}"></label><button type="submit" class="btn">Consultar</button></div><div id="resposta-dep" role="status">${respostaDeposito()}</div><p class="meta">Pela lista "${esc(D.lista)}". Não é o estoque de agora.</p></form>` : ''}
    <section class="cartao calc"><h3>Calculadora de ${ACRESCIMO}%</h3><div class="dupla"><label class="campo">Valor<input id="base" inputmode="decimal" autocomplete="off" maxlength="14" placeholder="17,50" value="${esc(base)}"></label><p class="campo">Com ${ACRESCIMO}% a mais<output id="com-acrescimo" for="base">${contaAcrescimo()}</output></p><p class="campo">Diferença<output id="diferenca" for="base">${diferenca()}</output></p></div></section></div>
    <h3>Buscar produtos</h3>${n ? `<p class="meta">A diferença já vem da calculadora, mas você pode digitar outro valor.</p>
    <form id="form-valor" class="cartao"><label class="campo">Valor<input id="valor" inputmode="decimal" autocomplete="off" maxlength="14" placeholder="33,40" value="${esc(valor)}"></label><button type="submit" class="btn principal largo">Buscar produtos</button></form>
    <div id="combinacoes" role="status">${respostaFechar()}</div>` : '<p class="vazio">A lista de produtos ainda não foi carregada.</p>'}
    <button type="button" class="btn" data-lista>${n ? 'Trocar a lista de produtos' : 'Carregar lista de produtos'}</button>${n ? `<p class="meta">Lista em uso: ${n === 1 ? '1 produto' : `${n.toLocaleString('pt-BR')} produtos`}, de "${esc(D.lista)}".</p>` : ''}`;
}
function buscarValor() {
  valor = $('#valor').value; const alvo = centavos(valor);
  combinacao = !alvo ? { erro: 'Digite um valor em reais, por exemplo 33,40.' } : alvo > TETO_VALOR ? { erro: `O maior valor que dá para buscar é ${reais(TETO_VALOR)}.` } : { alvo, ...fecharValor(D.produtos, alvo) };
  vistas = new Set((combinacao.exatas || []).map(chaveDe));
  $('#combinacoes').innerHTML = respostaFechar(); if (combinacao.erro) $('#valor').focus();
}
function outrasCombinacoes() { // same amount as the answer on screen, only combinations not shown yet
  const { exatas } = fecharValor(D.produtos, combinacao.alvo, { evitar: vistas });
  if (exatas.length) { combinacao = { ...combinacao, exatas }; exatas.forEach((c) => vistas.add(chaveDe(c))); } else combinacao = { ...combinacao, fim: true };
  $('#combinacoes').innerHTML = respostaFechar(); if (exatas.length) $('#combinacoes').scrollIntoView({ block: 'start' });
}
const falhaDe = (x, motivo) => ({ codigo: x.codigo, ano: x.ano, motivo, telefone: x.telefone || x.ruim });
const ACOES = { // server call, local copy, and what is said when it works or fails
  enviada: [(x) => api.marcarParabens({ codigo: x.codigo, ano: x.ano }), (x) => D.parabens.push({ codigo: x.codigo, ano: x.ano }), 'marcada como enviada.', 'não ficou marcada como enviada.'],
  tirar: [(x) => api.tirarDaLista({ codigo: x.codigo, fora: true }), (x) => D.tirados.push({ codigo: x.codigo, fora: true }), 'não vai mais aparecer para enviar. Se foi engano, use Voltar para a lista, no fim da tela.', 'não saiu da lista.'],
  voltar: [(x) => api.tirarDaLista({ codigo: x.codigo, fora: false }), (x) => D.tirados.push({ codigo: x.codigo, fora: false }), 'voltou para a lista.', 'não voltou para a lista.'],
  falha: [(x, m) => api.marcarFalha(falhaDe(x, m)), (x, m) => D.falhas.push(falhaDe(x, m)), 'motivo anotado.', 'o motivo não foi anotado.'],
  tentar: [(x) => api.marcarFalha(falhaDe(x, 'tentar')), (x) => D.falhas.push(falhaDe(x, 'tentar')), 'voltou para a lista.', 'não voltou para a lista.'],
};
async function acaoNiver(b) {
  if (salvando) return dizer('info', 'Ainda salvando. Espere um instante e toque de novo.');
  const x = [...L.niver.enviar, ...L.niver.tirados, ...L.niver.falhas].find((i) => i.codigo === b.dataset.codNiver), [gravar, guardar, ok, falhou] = ACOES[b.dataset.acao], rotulo = b.textContent;
  salvando = true; b.disabled = true; b.textContent = 'Salvando…';
  try {
    await gravar(x, b.dataset.motivo); guardar(x, b.dataset.motivo); delete L.niver; delete textos[x.codigo];
    if (aba === 'niver' && !ficha) { desenhar(); $('#main h2').focus({ preventScroll: true }); }
    const outro = b.dataset.acao === 'falha' && L.niver?.enviar.find((i) => i.codigo === x.codigo); // the other number in the record is still untried
    dizer('ok pulso', `${x.nome}: ${ok}${outro ? ` Continua na lista com o outro número, ${fone(outro.telefone)}.` : ''}`);
  } catch (err) {
    b.disabled = false; b.textContent = rotulo; dizer('erro', `${x.nome}: ${falhou} ${err.message}`);
    if (!api.logado()) login(`${x.nome}: ${falhou} ${err.message}`);
  } finally { salvando = false; }
}

let saindo = false;
function login(motivo = '') { // motivo: why the person has to sign in again (expired session)
  if (saindo) return;
  D = VAZIO(); textos = {}; indexar(); // shared computer: nothing of the ended session stays behind the sign-in form
  $('#nav').hidden = $('#dados').hidden = $('#mais').hidden = true; $('#quem').textContent = 'Contas a receber';
  $('#main').innerHTML = `<form class="cartao entrada" id="login"><img src="logo.png" alt="Talento Construção, Móveis e Decoração"><h2>Entre na Cobrança</h2><div id="msg" role="alert">${motivo ? `<p class="aviso atencao">${esc(motivo)}</p>` : ''}</div><label class="campo">E-mail<input name="email" type="email" autocomplete="username" required></label><label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" required></label><button type="submit" class="btn principal largo">Entrar</button></form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Entrando…';
    try { await api.entrar(f.get('email'), f.get('senha')); await iniciar(); } catch (err) { b.disabled = false; b.textContent = 'Entrar'; $('#msg').innerHTML = `<p class="aviso erro">${esc(err.message)}</p>`; }
  };
}
let rolagem = 0, daLista = false; // list scroll position, restored when coming back from a client; false = opened by address, there is nothing to go back to
function desenhar() {
  if (saindo || carregando || !D.config.dados_de) return; // nothing loaded: an empty list would read as "nobody to charge"
  $('#main').innerHTML = ficha ? telaFicha(ficha) : aba === 'hoje' ? telaHoje() : aba === 'atrasadas' ? telaAtrasadas() : aba === 'resumo' ? telaResumo() : aba === 'niver' ? telaNiver() : aba === 'fechar' ? telaFechar() : telaClientes();
  document.querySelectorAll('#nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.v === aba && !ficha ? 'page' : 'false'));
  $('#dados').hidden = ['niver', 'fechar'].includes(aba) && !ficha; // that notice is about charging
  $('#abrir-carga').classList.toggle('principal', velhos() > 0 && !ficha); // one red button per screen: on a client it is the WhatsApp one
  if ($('#form-valor')) $('#base').onkeydown = (e) => { if (e.key === 'Enter') { buscarValor(); $('#combinacoes').scrollIntoView({ block: 'nearest' }); } };
  if ($('#form-deposito')) $('#form-deposito').onsubmit = (e) => { e.preventDefault(); codigoDep = $('#codigo-dep').value.trim(); $('#resposta-dep').innerHTML = respostaDeposito(); if (!codigoDep) $('#codigo-dep').focus(); else $('#codigo-dep').select(); };
  if ($('#form-valor')) $('#form-valor').onsubmit = (e) => { e.preventDefault(); buscarValor(); };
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
  if (e.target.closest('[data-outras]')) { outrasCombinacoes(); return; }
  if (e.target.closest('[data-lista]')) { zerarLista(); $('#carga-lista').showModal(); return; }
  if (e.target.closest('[data-carregar]')) { abrirNiver(); return; }
  const m = e.target.closest('[data-acao]');
  if (m) { acaoNiver(m); return; }
  const f = e.target.closest('[data-f]');
  if (f) { filtro = f.dataset.f; document.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === filtro)); $('#lista').innerHTML = listaClientes(); }
};
$('#main').addEventListener('input', (e) => { // the link always carries what is written on screen
  if (e.target.id === 'base') { // the difference goes to the search below (user, 2026-12-30: the product must be worth the difference, not the total); the old answer leaves, it was for another amount
    base = e.target.value; $('#com-acrescimo').textContent = contaAcrescimo(); $('#diferenca').textContent = diferenca();
    const c = centavos(base); valor = c ? ((comAcrescimo(c) - c) / 100).toFixed(2).replace('.', ',') : ''; combinacao = null;
    if ($('#valor')) { $('#valor').value = valor; $('#combinacoes').innerHTML = ''; }
    return;
  }
  const n = e.target.closest('[data-niver]'); if (!n) return;
  const cod = n.dataset.niver; textos[cod] = e.target.value; n.querySelector('a').href = linkZap(L.niver.enviar.find((x) => x.codigo === cod).telefone, e.target.value);
});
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
  if (!prometeu && f.promessa_em) { dizer('erro', 'Você preencheu a data da promessa. Escolha Prometeu pagar em Resultado, ou apague a data.'); form.resultado.focus(); return; }
  const novo = { cliente: ficha, canal: f.canal, resultado: f.resultado, promessa_em: prometeu ? f.promessa_em : null, obs: f.obs.trim() || null };
  if (salvando) { dizer('info', 'Ainda salvando a cobrança anterior. Espere um instante e toque em Salvar de novo.'); return; }
  const saiu = () => ficha === novo.cliente ? '' : D.clientes.find((c) => c.codigo === novo.cliente)?.nome || 'Outro cliente'; // went to another screen before the answer came
  salvando = true; b.disabled = true; b.textContent = 'Salvando…'; $('#aviso').textContent = '';
  try {
    D.contatos.push(await api.registrarContato(novo)); K = agrupar(D.contatos); delete R[novo.cliente]; L = {};
    if (!ficha || !saiu()) { desenhar(); $('#main h2').focus({ preventScroll: true }); } // never wipe what is being typed for another client
    dizer('ok pulso', saiu() ? `${saiu()}: cobrança salva.` : 'Cobrança salva.');
  } catch (err) {
    b.disabled = false; b.textContent = 'Salvar';
    if (err.semRede) dizer('erro', `${saiu() ? saiu() + ': a' : 'A'} internet falhou e não sei se a cobrança foi salva. Recarregue a tela e confira o histórico antes de salvar de novo.`);
    else dizer('erro', saiu() ? `${saiu()}: a cobrança não foi salva. ${err.message}` : err.message);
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
  $('#quem').textContent = api.email() || 'Contas a receber'; $('#sair').hidden = !api.ao_vivo; $('#mais').hidden = false; r.disabled = true;
  carregando = true; $('#main').innerHTML = `<p class="meta" role="status">Carregando…</p>${'<div class="sk"></div>'.repeat(4)}`;
  try {
    const novos = await api.carregar(); carregando = false; if (saindo) return;
    D = novos; combinacao = null; indexar(); ficha = daHash(); $('#nav').hidden = false; idade(); desenhar();
  } catch (err) {
    carregando = false; if (saindo) return;
    $('#main').innerHTML = `<div class="aviso erro" role="alert"><p>${esc(err.message)}</p><button type="button" class="btn" id="tentar">Tentar de novo</button></div>`; $('#tentar').onclick = iniciar;
    if (!api.logado()) login(err.message);
  } finally { r.disabled = false; }
}
document.querySelectorAll('#nav button').forEach((b) => { b.onclick = () => { aba = b.dataset.v; if (ficha) history.replaceState(null, '', location.pathname + location.search); ficha = null; desenhar(); scrollTo(0, 0); }; });
$('#atualizar').onclick = iniciar;
$('#relatar').onclick = () => { $('#relato-aviso').innerHTML = ''; $('#relato').showModal(); };
addEventListener('click', (e) => { if (!e.target.closest('#mais > summary')) $('#mais').open = false; }); // a tap anywhere, or on an option, closes the menu
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#mais').open) { $('#mais').open = false; $('#mais summary').focus(); } });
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
    // A due-date filter in HighSoft drops every older debt at once: say it by name, before the database asks for confirmation.
    const inicio = carga.abertos.reduce((m, x) => x[2] < m ? x[2] : m, '9'), somem = D.titulos.filter((t) => !t.pago_em && !t.saiu_em && t.vencimento < inicio);
    const filtrado = somem.length >= 20 ? `<p class="aviso erro"><b>Parece que este relatório saiu com filtro de data.</b> Ele começa em ${inicio.split('-').reverse().join('/')}, e o app tem ${somem.length.toLocaleString('pt-BR')} títulos em aberto mais antigos, que sairiam da lista. Toque em Cancelar e tire de novo sem filtro.</p>` : '';
    avisar(`<section class="cartao"><h3>Relatório de ${data(carga.data)}</h3><div class="rl"><span>Contas em aberto</span><b>${carga.abertos.length.toLocaleString('pt-BR')}</b></div>${linha('Total, sem cartão e Pix', carga.total)}${carga.pagos.length ? `<div class="rl"><span>Títulos pagos, até ${data(carga.pagosAte)}</span><b>${carga.pagos.length.toLocaleString('pt-BR')}</b></div>` : ''}</section>
      ${carga.data === api.hoje ? '' : '<p class="aviso atencao">Este relatório não é de hoje: quem pagou depois dele continua na lista.</p>'}${filtrado}`);
    $('#gravar').hidden = false; $('#gravar').classList.toggle('principal', !filtrado); $(filtrado ? '#fechar-carga' : '#gravar').focus();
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
// ---- Carregar aniversários: same steps, for the RTF report ----
let pessoas = null;
const avisarNiver = (html) => { $('#carga-niver-aviso').innerHTML = html; }, zerarNiver = () => { pessoas = null; avisarNiver(''); $('#gravar-niver').hidden = true; };
const abrirNiver = () => { zerarNiver(); $('#carga-niver').showModal(); };
$('#fechar-niver').onclick = () => $('#carga-niver').close();
$('#carga-niver').oncancel = (e) => { if ($('#fechar-niver').disabled) e.preventDefault(); };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#fechar-niver').disabled) e.preventDefault(); });
$('#arquivos-niver').onchange = async (e) => {
  const arquivos = [...e.target.files]; if (!arquivos.length) return;
  zerarNiver(); avisarNiver('<p class="lendo">Lendo…</p>'); e.target.disabled = true;
  try {
    const m = new Map(); let semData = 0; // files of different months repeat the clients without a date: count them once
    for (const f of arquivos) { const r = lerAniversarios(await f.arrayBuffer(), f.name); r.pessoas.forEach((p) => m.set(p[0], p)); semData = Math.max(semData, r.semData); }
    pessoas = [...m.values()]; const dias = pessoas.map((p) => p[3]).sort(), partes = mesesIncompletos(dias).map(mes).join(' e '), br = (d) => d.split('-').reverse().join('/');
    avisarNiver(`<section class="cartao"><div class="rl"><span>Clientes com data de nascimento</span><b>${pessoas.length}</b></div><div class="rl"><span>Do primeiro ao último aniversário</span><b>${br(dias[0])} a ${br(dias.at(-1))}</b></div><div class="rl"><span>Sem data no cadastro, ficam de fora</span><b>${semData}</b></div></section>${partes ? `<p class="aviso atencao">Parece que faltam dias de <b>${partes}</b>. Se o arquivo não tem o mês inteiro, quem ficou de fora não vai aparecer. Tire do dia 1 ao último dia do mês.</p>` : ''}`);
    $('#gravar-niver').hidden = false; $('#gravar-niver').focus();
  } catch (err) { avisarNiver(`<p class="aviso erro">${esc(err.message)}</p>`); } finally { e.target.disabled = false; e.target.value = ''; }
};
$('#gravar-niver').onclick = async () => {
  const b = $('#gravar-niver'), n = pessoas.length, travar = (v) => { b.disabled = $('#arquivos-niver').disabled = $('#fechar-niver').disabled = v; }; travar(true); b.textContent = 'Salvando…';
  try { await api.importarAniversarios(pessoas); await iniciar(); $('#carga-niver').close(); dizer('ok pulso', `Aniversários salvos: ${n}.`); }
  catch (err) {
    avisarNiver(`<p class="aviso erro">${esc(err.message)}</p>`);
    if (!api.logado()) { $('#carga-niver').close(); login('Os aniversários não foram salvos. ' + err.message); }
  } finally { travar(false); b.textContent = 'Salvar'; }
};
// ---- List of "Fechar valor" ----
let lista = null;
const avisarLista = (html) => { $('#carga-lista-aviso').innerHTML = html; }, zerarLista = () => { lista = null; avisarLista(''); $('#gravar-lista').hidden = true; };
$('#fechar-lista').onclick = () => $('#carga-lista').close();
$('#carga-lista').oncancel = (e) => { if ($('#fechar-lista').disabled) e.preventDefault(); };
$('#arquivo-lista').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  zerarLista(); avisarLista('<p class="lendo">Lendo…</p>'); e.target.disabled = true;
  try {
    lista = { nome: f.name, ...await lerListaValor(await f.arrayBuffer(), f.name) };
    avisarLista(`<section class="cartao"><div class="rl"><span>Produtos que entram</span><b>${lista.itens.length}</b></div><div class="rl"><span>Sem preço ou com menos de 1 unidade, ficam de fora</span><b>${lista.fora}</b></div></section>`);
    $('#gravar-lista').hidden = false; $('#gravar-lista').focus();
  } catch (err) { avisarLista(`<p class="aviso erro">${esc(err.message)}</p>`); } finally { e.target.disabled = false; e.target.value = ''; }
};
$('#gravar-lista').onclick = async () => {
  const b = $('#gravar-lista'), n = lista.itens.length, travar = (v) => { b.disabled = $('#arquivo-lista').disabled = $('#fechar-lista').disabled = v; }; travar(true); b.textContent = 'Salvando…';
  try { await api.salvarLista(lista.nome, lista.itens); await iniciar(); $('#carga-lista').close(); dizer('ok pulso', `Lista salva: ${n} produtos.`); }
  catch (err) {
    avisarLista(`<p class="aviso erro">${esc(err.message)}</p>`);
    if (!api.logado()) { $('#carga-lista').close(); login('A lista não foi salva. ' + err.message); }
  } finally { travar(false); b.textContent = 'Salvar'; }
};
// ---- Relatar problema ou melhoria: same form and words in every Talento app ----
$('#fechar-relato').onclick = () => $('#relato').close();
$('#form-relato').onsubmit = async (e) => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), b = $('#enviar-relato'), avisar = (t) => { $('#relato-aviso').innerHTML = `<p class="aviso erro">${esc(t)}</p>`; };
  f.description = f.description.trim();
  if (f.description.length < 10) { avisar('Escreva um pouco mais, para dar para entender.'); e.target.description.focus(); return; }
  b.disabled = true; b.textContent = 'Enviando…'; $('#relato-aviso').innerHTML = '';
  try { await api.relatar({ ...f, tela: ficha ? 'Cliente' : $(`#nav [data-v=${aba}]`).textContent }); e.target.reset(); $('#relato').close(); dizer('ok pulso', api.ao_vivo ? 'Relato enviado.' : 'Prévia: nada foi enviado.'); }
  catch (err) { // the text stays in the form
    avisar('Não foi enviado. Confira a internet e toque em Enviar de novo.');
    if (!api.logado()) { $('#relato').close(); login('O relato não foi enviado. ' + err.message); }
  } finally { b.disabled = false; b.textContent = 'Enviar relato'; }
};
// Shared cashier computer: Sair clears the screen at once and reloads, so no pending answer can draw client data again.
$('#sair').onclick = async () => {
  saindo = true; $('#nav').hidden = $('#dados').hidden = $('#mais').hidden = true; $('#main').innerHTML = '<p class="meta" role="status">Saindo…</p>';
  await api.sair(); history.replaceState(null, '', location.pathname + location.search); location.reload();
};
api.logado() ? iniciar() : login();
