// Demo mode (no config): invented sample data, nothing is saved. Live mode: Supabase REST with the owner's/cashier's login.
const CFG = window.COB_CFG || {};
export const ao_vivo = Boolean(CFG.url && CFG.publishableKey);
const KEY = 'talento-cobranca-session';
let sessao = null;
try { sessao = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { sessao = null; }
const guardar = (v) => { sessao = v; v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); };
const H = () => ({ apikey: CFG.publishableKey, Authorization: 'Bearer ' + (sessao?.access_token || CFG.publishableKey), 'Content-Type': 'application/json' });

const SEM_REDE = 'Sem conexão com o servidor. Confira a internet e tente de novo.';
const rede = async (url, opcoes) => { try { return await fetch(url, opcoes); } catch { throw new Error(SEM_REDE); } };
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
  const nova = n.ok ? await n.json().catch(() => { throw new Error(SEM_REDE); }) : null; // body first: no await between the check and the write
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
  if (!r.ok) throw new Error('Acesso negado ou servidor indisponível (' + r.status + ').');
  return r;
}
// Ends this device's session on the server, not the other devices of the same login.
async function encerrar(s) {
  const fim = (token) => rede(CFG.url + '/auth/v1/logout?scope=local', { method: 'POST', keepalive: true, headers: { apikey: CFG.publishableKey, Authorization: 'Bearer ' + token } });
  if (![401, 403].includes((await fim(s.access_token)).status)) return;
  const n = await trocar(s.refresh_token); // access token expired (1h): renew once just to be able to end it
  if (n.ok) await fim((await n.json()).access_token);
}
const pedir = async (caminho, opcoes) => { const t = await (await resposta(caminho, opcoes)).text(); return t ? JSON.parse(t) : null; };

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
