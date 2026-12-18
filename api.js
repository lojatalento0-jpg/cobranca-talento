// Demo mode (no config): invented sample data, nothing is saved. Live mode: Supabase REST with the owner's/cashier's login.
const CFG = window.COB_CFG || {};
export const ao_vivo = Boolean(CFG.url && CFG.publishableKey);
const KEY = 'talento-cobranca-session';
let sessao = null;
try { sessao = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { sessao = null; }
const guardar = (v) => { sessao = v; v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); };
const H = () => ({ apikey: CFG.publishableKey, Authorization: 'Bearer ' + (sessao?.access_token || CFG.publishableKey), 'Content-Type': 'application/json' });

const rede = async (url, opcoes) => { try { return await fetch(url, opcoes); } catch { throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.'); } };
let renovando = null; // parallel requests share one refresh: the refresh token is single-use
const renovar = () => renovando ||= (async () => {
  const n = await rede(CFG.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: CFG.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: sessao.refresh_token }) });
  if (!n.ok) { guardar(null); throw new Error('Sessão expirada. Entre novamente.'); }
  guardar(await n.json());
})().finally(() => { renovando = null; });

async function resposta(caminho, opcoes = {}, tentar = true) {
  const r = await rede(CFG.url + caminho, { ...opcoes, headers: { ...H(), ...opcoes.headers } });
  if (r.status === 401 && sessao && tentar) { await renovar(); return resposta(caminho, opcoes, false); }
  if (!r.ok) throw new Error('Acesso negado ou servidor indisponível (' + r.status + ').');
  return r;
}
const pedir = async (caminho, opcoes) => { const t = await (await resposta(caminho, opcoes)).text(); return t ? JSON.parse(t) : null; };

const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // local date, not UTC
const hoje = iso(new Date());
const somar = (n) => iso(new Date(Date.now() + n * 86400000));
const DEMO = {
  clientes: [
    { codigo: '1001', nome: 'Construtora Exemplo A', telefone: '(48) 90000-0001' },
    { codigo: '1002', nome: 'Pedreiro Exemplo B', telefone: '(48) 90000-0002' },
    { codigo: '1003', nome: 'Reformas Exemplo C', telefone: '(48) 90000-0003' },
    { codigo: '1004', nome: 'Obras Exemplo D', telefone: '(48) 90000-0004' },
    { codigo: '1005', nome: 'Marcenaria Exemplo E', telefone: '(48) 90000-0005' },
    { codigo: '1006', nome: 'Instalações Exemplo F', telefone: '(48) 90000-0006' },
    { codigo: '1007', nome: 'Hidráulica Exemplo G', telefone: '(48) 90000-0007' },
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
  ],
};

export const api = {
  ao_vivo, logado: () => !ao_vivo || Boolean(sessao),
  async entrar(email, senha) {
    const r = await fetch(CFG.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: CFG.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: senha }) });
    if (!r.ok) throw new Error('Login não aceito.'); guardar(await r.json());
  },
  sair() { // also ends the session on the server, so a copied token stops working (shared cashier PC)
    if (ao_vivo && sessao) fetch(CFG.url + '/auth/v1/logout', { method: 'POST', headers: H() }).catch(() => {});
    guardar(null);
  },
  hoje,
  async carregar() {
    if (!ao_vivo) return DEMO;
    // The server returns at most 1000 rows per request: the first page tells the total, the rest come in parallel.
    const todos = async (tabela, colunas, ordem) => {
      const url = (o) => `/rest/v1/${tabela}?select=${colunas}&order=${ordem}&limit=1000&offset=${o}`;
      const r = await resposta(url(0), { headers: { Prefer: 'count=exact' } });
      const total = Number((r.headers.get('Content-Range') || '').split('/')[1]) || 0, primeira = await r.json();
      const resto = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => pedir(url((i + 1) * 1000))));
      return primeira.concat(...resto);
    };
    const [clientes, titulos, contatos] = await Promise.all([
      todos('cob_clientes', 'codigo,nome,telefone,sem_cobranca', 'codigo'),
      todos('cob_titulos', 'cliente,numero,vencimento,valor,pago_em,valor_pago&saiu_em=is.null', 'id'), // titles that left the HighSoft report stay in the DB, not on screen
      todos('cob_contatos', 'id,cliente,quando,canal,resultado,promessa_em,obs', 'id'),
    ]);
    // numeric columns may arrive as text; sums must never concatenate
    titulos.forEach((t) => { t.valor = Number(t.valor) || 0; if (t.valor_pago != null) t.valor_pago = Number(t.valor_pago) || 0; });
    return { clientes, titulos, contatos };
  },
  async registrarContato(c) {
    if (!ao_vivo) { return { ...c, id: Date.now(), quando: new Date().toISOString() }; }
    const [novo] = await pedir('/rest/v1/cob_contatos', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(c) }); // author and time are set by the database
    return novo;
  },
};
