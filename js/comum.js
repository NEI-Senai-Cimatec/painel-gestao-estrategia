/* Funções comuns: datas, texto, hash de senha e sessão. */
(function (g) {
  'use strict';

  // ---------- SHA-256 (puro JS, funciona também em file://) ----------
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    const bytes = new TextEncoder().encode(ascii);
    const K = [], H = [];
    let n = 2, c = 0;
    const isPrime = x => { for (let i = 2; i * i <= x; i++) if (x % i === 0) return false; return true; };
    while (c < 64) {
      if (isPrime(n)) {
        if (c < 8) H[c] = (Math.pow(n, 1 / 2) * 4294967296) | 0;
        K[c++] = (Math.pow(n, 1 / 3) * 4294967296) | 0;
      }
      n++;
    }
    const l = bytes.length, bitLen = l * 8;
    const withPad = ((l + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(withPad);
    m.set(bytes); m[l] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(withPad - 4, bitLen >>> 0);
    dv.setUint32(withPad - 8, Math.floor(bitLen / 4294967296));
    const w = new Array(64);
    for (let j = 0; j < withPad; j += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(j + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, cc, d, e, f, gg, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25);
        const ch = (e & f) ^ (~e & gg);
        const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22);
        const maj = (a & b) ^ (a & cc) ^ (b & cc);
        const t2 = (S0 + maj) | 0;
        h = gg; gg = f; f = e; e = (d + t1) | 0; d = cc; cc = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + cc) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + gg) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  const hashSenha = (usuario, senha) => sha256(`${String(usuario).trim()}:${senha}`);

  // ---------- Datas (sempre meia-noite local, sem fuso) ----------
  function parseData(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
    if (typeof v === 'number') { // número de série do Excel
      const d = new Date(Math.round((v - 25569) * 86400000));
      return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    const d = new Date(s);
    return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const pad = n => String(n).padStart(2, '0');
  const fmtData = d => d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  const isoData = d => d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
  const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const fmtMesAno = d => d ? `${MESES[d.getMonth()]}/${d.getFullYear()}` : '';
  const DIA = 86400000;
  const diasEntre = (a, b) => Math.round((b - a) / DIA);
  function hoje() {
    const cfg = g.PAINEL_CONFIG || {};
    const url = new URLSearchParams(location.search).get('ref');
    const salvo = sessionStorage.getItem('painel_ref');
    return parseData(url || salvo || cfg.DATA_REFERENCIA) || parseData(new Date());
  }
  const agoraTexto = () => { const d = new Date(); return `${fmtData(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  // ---------- Texto ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[ch]));
  const slug = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const pct = x => `${Math.round((x || 0) * 100)}%`;

  // ---------- Sessão ----------
  const Sessao = {
    salvar(obj, lembrar) {
      const s = JSON.stringify(obj);
      sessionStorage.setItem('painel_sessao', s);
      try { if (lembrar) localStorage.setItem('painel_sessao', s); else localStorage.removeItem('painel_sessao'); } catch (e) { }
    },
    ler() {
      let s = sessionStorage.getItem('painel_sessao');
      if (!s) { try { s = localStorage.getItem('painel_sessao'); } catch (e) { } }
      try { return s ? JSON.parse(s) : null; } catch (e) { return null; }
    },
    sair() {
      sessionStorage.removeItem('painel_sessao');
      sessionStorage.removeItem('painel_cache_dados');
      try { localStorage.removeItem('painel_sessao'); } catch (e) { }
    }
  };

  g.U = { sha256, hashSenha, parseData, fmtData, isoData, fmtMesAno, diasEntre, hoje, agoraTexto, esc, slug, pct, Sessao, DIA };
})(window);
