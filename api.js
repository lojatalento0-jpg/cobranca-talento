// Demo mode (no config): invented sample data, nothing is saved. Live mode: Supabase REST with the owner's/cashier's login.
const CFG = window.COB_CFG || {};
export const ao_vivo = Boolean(CFG.url && CFG.publishableKey);
const KEY = 'talento-cobranca-session';
let sessao = null;
try { sessao = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { sessao = null; }
const guardar = (v) => { sessao = v; v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); };
const H = () => ({ apikey: CFG.publishableKey, Authorization: 'Bearer ' + (sessao?.access_token || CFG.publishableKey), 'Content-Type': 'application/json' });

const SEM_REDE = 'Sem conexão com o servidor. Confira a internet e tente de novo.';
const semRede = () => { throw Object.assign(new Error(SEM_REDE), { semRede: true }); }; // also for an answer cut in the middle
const rede = (url, opcoes) => fetch(url, opcoes).catch(semRede);
const trocar = (refresh_token) => rede(CFG.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: CFG.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token }) });

// localStorage is the truth: the Portal or another tab may log out, renew, or log another person in.
const lida = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const quem = (s) => (s ? s.user?.id ?? '?' : null);
// Every request belongs to the person who started it: if the stored session is no longer theirs, stop and reload.
// Nobody logged in anymore (Sair, expired session): only stop; a reload would cut the server logout short.
const conferir = (dono) => {
  const atual = lida();
  if (quem(atual) !== dono) { if (sessao || atual) location.reload(); throw new Error('A sessão mudou. Abra a página de novo.'); }
  sessao = atual;
};
if (ao_vivo) {
  const recarregar = () => { if (quem(lida()) !== quem(sessao)) location.reload(); };
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) recarregar(); });
  addEventListener('pageshow', (e) => { if (e.persisted) recarregar(); }); // page restored from the back/forward cache
}

let renovando = null; // parallel requests share one refresh: the refresh token is single-use
const renovar = (dono) => renovando ||= (async () => {
  const enviado = sessao.refresh_token, n = await trocar(enviado);
  if (!n.ok && ![400, 401, 403].includes(n.status)) throw new Error(`O servidor não respondeu direito agora (${n.status}). Tente de novo em alguns minutos.`); // a hiccup, not a refusal: keep the session
  const nova = n.ok ? await n.json().catch(semRede) : null; // body first: no await between the check and the write
  conferir(dono);
  if (sessao.refresh_token !== enviado) return; // another tab of the same person renewed first: theirs wins
  guardar(nova);
  if (!nova) throw new Error('Sessão expirada. Entre novamente.');
})().finally(() => { renovando = null; });

async function resposta(caminho, opcoes = {}) {
  const dono = quem(sessao); conferir(dono);
  const token = sessao?.access_token, enviar = () => rede(CFG.url + caminho, { ...opcoes, headers: { ...H(), ...opcoes.headers } });
  let r = await enviar();
  if (r.status === 401 && token) {
    conferir(dono);
    if (sessao.access_token === token) await renovar(dono); // otherwise it was already renewed meanwhile
    conferir(dono);
    r = await enviar();
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({})); // P0001 = plain Portuguese message written by our own database function
    const texto = e.code === 'P0001' ? e.message : r.status === 403 ? 'Este login não tem permissão para isso. Saia e entre com outro login.' : `O servidor não respondeu direito agora (${r.status}). Tente de novo em alguns minutos.`;
    throw Object.assign(new Error(texto), { confirmar: e.hint === 'confirmar' });
  }
  return r;
}
// Ends this device's session on the server, not the other devices of the same login.
async function encerrar(s) {
  const fim = (token) => rede(CFG.url + '/auth/v1/logout?scope=local', { method: 'POST', keepalive: true, headers: { apikey: CFG.publishableKey, Authorization: 'Bearer ' + token } });
  if (![401, 403].includes((await fim(s.access_token)).status)) return;
  const n = await trocar(s.refresh_token); // access token expired (1h): renew once just to be able to end it
  if (n.ok) await fim((await n.json()).access_token);
}
const pedir = async (caminho, opcoes) => { const t = await (await resposta(caminho, opcoes)).text().catch(semRede); return t ? JSON.parse(t) : null; };

const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // local date, not UTC
const hoje = iso(new Date());
const somar = (n) => iso(new Date(Date.now() + n * 86400000));
const DEMO = {
  clientes: [
    { codigo: '1001', nome: 'Construtora Exemplo A', telefone: '554890000001' },
    { codigo: '1002', nome: 'Pedreiro Exemplo B', telefone: '554890000002' },
    { codigo: '1003', nome: 'Reformas Exemplo C', telefone: '554890000003' },
    { codigo: '1004', nome: 'Obras Exemplo D', telefone: '554890000004' },
    { codigo: '1005', nome: 'Marcenaria Exemplo E', telefone: '554890000005' },
    { codigo: '1006', nome: 'Instalações Exemplo F', telefone: '554890000006' },
    { codigo: '1007', nome: 'Hidráulica Exemplo G', telefone: '554890000007' },
  ],
  titulos: [
    ...[-40, -70, -100].map((d, i) => ({ cliente: '1001', numero: 'A' + i, vencimento: somar(d), pago_em: somar(d - 3), valor: 800 })),
    { cliente: '1001', numero: 'A9', vencimento: somar(5), pago_em: null, valor: 950 },
    ...[-30, -60, -90].map((d, i) => ({ cliente: '1002', numero: 'B' + i, vencimento: somar(d), pago_em: somar(d + 1), valor: 400 })),
    { cliente: '1002', numero: 'B9', vencimento: somar(-4), pago_em: null, valor: 400 },
    ...[-50, -80].map((d, i) => ({ cliente: '1003', numero: 'C' + i, vencimento: somar(d), pago_em: somar(d + 40), valor: 1200 })),
    { cliente: '1003', numero: 'C9', vencimento: somar(-38), pago_em: null, valor: 1200 },
    { cliente: '1004', numero: 'D0', vencimento: somar(-12), pago_em: null, valor: 300 },
    ...[-35, -65, -95].map((d, i) => ({ cliente: '1005', numero: 'E' + i, vencimento: somar(d), pago_em: somar(d), valor: 650 })),
    { cliente: '1005', numero: 'E9', vencimento: somar(10), pago_em: null, valor: 650 },
    ...[-40, -75].map((d, i) => ({ cliente: '1006', numero: 'F' + i, vencimento: somar(d), pago_em: somar(d + 12), valor: 520 })),
    { cliente: '1006', numero: 'F9', vencimento: somar(-20), pago_em: null, valor: 520 },
    ...[-45, -75, -3].map((d, i) => ({ cliente: '1007', numero: 'G' + i, vencimento: somar(d), pago_em: somar(d), valor: 380 })),
    { cliente: '1007', numero: 'G9', vencimento: somar(-10), pago_em: null, valor: 450 },
    { cliente: '1001', numero: 'A8', vencimento: somar(-5), pago_em: somar(-5), valor: 900 },
    { cliente: '1003', numero: 'C8', vencimento: somar(-35), pago_em: null, valor: -150 }, // return credit
  ],
  contatos: [
    { id: 1, cliente: '1003', quando: somar(-20) + 'T10:00:00', canal: 'whatsapp', resultado: 'sem_resposta' },
    { id: 4, cliente: '1002', quando: somar(-35) + 'T10:00:00', canal: 'whatsapp', resultado: 'prometeu', promessa_em: somar(-29) },
    { id: 5, cliente: '1002', quando: somar(-63) + 'T10:00:00', canal: 'whatsapp', resultado: 'prometeu', promessa_em: somar(-59) },
    { id: 6, cliente: '1002', quando: somar(-91) + 'T10:00:00', canal: 'whatsapp', resultado: 'pagou' },
    { id: 7, cliente: '1006', quando: somar(-10) + 'T11:00:00', canal: 'whatsapp', resultado: 'sem_resposta' },
    { id: 8, cliente: '1006', quando: somar(-13) + 'T11:00:00', canal: 'whatsapp', resultado: 'sem_resposta' },
    { id: 3, cliente: '1006', quando: somar(-6) + 'T15:30:00', canal: 'whatsapp', resultado: 'sem_resposta' },
    { id: 2, cliente: '1003', quando: somar(-9) + 'T10:00:00', canal: 'telefone', resultado: 'prometeu', promessa_em: somar(-8), obs: 'Disse que paga na sexta' },
    { id: 9, cliente: '1004', quando: somar(-4) + 'T10:00:00', canal: 'telefone', resultado: 'prometeu', promessa_em: hoje },
  ],
  config: { pix: 'pix@exemplo.com.br', dados_de: somar(-1) },
  aniversariantes: [
    ['2001', 'ANA EXEMPLO DA SILVA', '(48) 90000-0011', 0], ['2002', 'BRUNO EXEMPLO', '(    )9000-0012', 0], ['2003', 'CARLA EXEMPLO', '(48) 3000-0013', 0],
    ['1002', 'PEDREIRO EXEMPLO B', '(48) 90000-0099', 0], ['2004', 'DIEGO EXEMPLO', '048 90000-0014', -1], ['2005', 'ELISA EXEMPLO', '(48) 90000-0015', -2], ['2006', 'FELIPE EXEMPLO', '(48) 90000-0016', 0],
    ['2007', 'GILDA EXEMPLO (FALECIDA)', '(48) 90000-0017', 0], ['2008', 'HEITOR EXEMPLO', '(48) 90000-0018', 1],
  ].map(([codigo, nome, telefone, n]) => ({ codigo, nome, telefone, aniversario: somar(n).slice(5) })),
  tirados: [],
  lista: 'lista de exemplo',
  produtos: [ // "Fechar valor"
    ['501', 'Joelho 90 soldável 25 mm', 40, 1.9], ['502', 'Fita veda rosca 18 mm x 10 m', 25, 4.6], ['503', 'Registro de esfera 25 mm', 8, 14.5], ['504', 'Torneira de jardim 1/2', 6, 18.9],
    ['505', 'Bucha com parafuso 8 mm, cartela', 30, 5.2], ['506', 'Lixa para parede grão 120', 60, 2.35], ['507', 'Rolo de pintura 23 cm', 10, 16.7], ['508', 'Tomada dupla 10 A', 15, 12.8],
  ].map(([codigo, descricao, quantidade, preco]) => ({ codigo, descricao, quantidade, preco })),
  falhas: [],
  parabens: [{ codigo: '2006', ano: +hoje.slice(0, 4) }],
};

const produtoDe = ([codigo, descricao, quantidade, preco]) => ({ codigo, descricao, quantidade, preco });
export const api = {
  ao_vivo, logado: () => !ao_vivo || Boolean(sessao), email: () => (ao_vivo && sessao?.user?.email) || '',
  async entrar(email, senha) {
    const r = await rede(CFG.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: CFG.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: senha }) });
    if (!r.ok) throw new Error(r.status === 400 ? 'E-mail ou senha não conferem. Confira e tente de novo.' : 'Não consegui entrar agora. Tente de novo em alguns minutos.'); guardar(await r.json().catch(semRede));
  },
  // Local logout is immediate; the server gets up to 3 s. The caller reloads the page afterwards.
  async sair() {
    const s = lida(), minha = quem(s) === quem(sessao), fim = minha ? s : sessao;
    if (minha) guardar(null); else sessao = null; // never erase another person's session
    if (ao_vivo && fim) await Promise.race([encerrar(fim).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
  },
  hoje,
  async carregar() {
    if (!ao_vivo) return DEMO;
    // The server returns at most 1000 rows per request: the first page tells the total, the rest come in parallel.
    const todos = async (tabela, colunas, ordem) => {
      const url = (o) => `/rest/v1/${tabela}?select=${colunas}&order=${ordem}&limit=1000&offset=${o}`;
      const r = await resposta(url(0), { headers: { Prefer: 'count=exact' } });
      const total = Number((r.headers.get('Content-Range') || '').split('/')[1]) || 0, primeira = await r.json().catch(semRede);
      const resto = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => pedir(url((i + 1) * 1000))));
      return primeira.concat(...resto);
    };
    const [clientes, titulos, contatos, config, aniversariantes, parabens, tirados, falhas, listas] = await Promise.all([
      todos('cob_clientes', 'codigo,nome,telefone,sem_cobranca', 'codigo'),
      todos('cob_titulos', 'cliente,numero,vencimento,valor,pago_em,valor_pago,saiu_em', 'id'),
      todos('cob_contatos', 'id,cliente,quando,canal,resultado,promessa_em,obs', 'id'),
      pedir('/rest/v1/cob_config?select=chave,valor'),
      todos('cob_aniversariantes', 'codigo,nome,telefone,aniversario', 'codigo'),
      todos('cob_parabens', 'codigo,ano', 'codigo,ano'),
      todos('cob_niver_tirados', 'codigo,fora', 'id'),
      todos('cob_niver_falhas', 'codigo,ano,motivo,telefone', 'id'),
      pedir('/rest/v1/cob_listas_valor?select=nome,itens&order=id.desc&limit=1'),
    ]);
    if (!config.length) throw new Error('Este login não tem acesso à Cobrança. Saia e entre com outro login.'); // the database hides every row from other logins: never show that as "nobody to charge"
    // numeric columns may arrive as text; sums must never concatenate
    titulos.forEach((t) => { t.valor = Number(t.valor) || 0; if (t.valor_pago != null) t.valor_pago = Number(t.valor_pago) || 0; });
    return { clientes, titulos, contatos, aniversariantes, parabens, tirados, falhas, lista: listas[0]?.nome || '', produtos: (listas[0]?.itens || []).map(produtoDe), config: Object.fromEntries(config.map((x) => [x.chave, x.valor])) };
  },
  // One load of the HighSoft reports, all or nothing in the database. confirma = save even if it takes too many titles off the list.
  async importar(c, confirma) {
    if (!ao_vivo) { DEMO.config.dados_de = c.data; return; }
    await pedir('/rest/v1/rpc/cob_importar', { method: 'POST', body: JSON.stringify({ p_data: c.data, p_clientes: c.clientes, p_abertos: c.abertos, p_pagos: c.pagos, p_confirma: Boolean(confirma) }) });
  },
  // Adds or updates by client code; whoever is not in the file stays as it was (one file per month).
  async importarAniversarios(pessoas) {
    if (ao_vivo) return pedir('/rest/v1/rpc/cob_importar_aniversarios', { method: 'POST', body: JSON.stringify({ p_lista: pessoas }) });
    const m = new Map(DEMO.aniversariantes.map((a) => [a.codigo, a]));
    pessoas.forEach(([codigo, nome, telefone, aniversario]) => m.set(codigo, { codigo, nome, telefone, aniversario })); DEMO.aniversariantes = [...m.values()];
  },
  // Whole new list for "Fechar valor"; the app always uses the newest one.
  async salvarLista(nome, itens) {
    if (ao_vivo) return pedir('/rest/v1/cob_listas_valor', { method: 'POST', body: JSON.stringify({ nome: nome.slice(0, 200), itens }) });
    DEMO.lista = nome; DEMO.produtos = itens.map(produtoDe);
  },
  // One greeting per client per year. Already marked on the other computer = same result, not an error.
  async marcarParabens(p) {
    if (ao_vivo) await pedir('/rest/v1/cob_parabens', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify(p) });
  },
  // Taken off the birthday list by hand, or put back: always a new row, nothing is erased.
  async tirarDaLista(t) {
    if (ao_vivo) await pedir('/rest/v1/cob_niver_tirados', { method: 'POST', body: JSON.stringify(t) });
  },
  // Why a greeting could not be sent, or 'tentar' to put the person back. Always a new row.
  async marcarFalha(f) {
    if (ao_vivo) await pedir('/rest/v1/cob_niver_falhas', { method: 'POST', body: JSON.stringify(f) });
  },
  // Report about the app itself, read in the Painel. tela: fixed screen name, never client data.
  async relatar({ kind, description, impact, tela }) {
    if (ao_vivo) await pedir('/rest/v1/rpc/send_app_report', { method: 'POST', body: JSON.stringify({ p_app: 'billing', p_kind: kind, p_description: description, p_impact: impact, p_tela: tela }) });
  },
  async registrarContato(c) {
    if (!ao_vivo) { return { ...c, id: Date.now(), quando: new Date().toISOString() }; }
    const [novo] = await pedir('/rest/v1/cob_contatos', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(c) }); // author and time are set by the database
    return novo;
  },
};
