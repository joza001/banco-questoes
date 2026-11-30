(() => {
  'use strict';

  /* ===================== Utilidades ===================== */
  const CFG = window.APP_CONFIG || {};
  const K = { resp: 'bq_respostas_v1', sess: 'bq_sessao_v1', tema: 'bq_tema' };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cheio/bloqueado */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const uuid = () =>
    (crypto.randomUUID ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      }));
  const fmtPct = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  const chave = (m, a) => m + '\u0001' + a;
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  };

  /* ===================== Estado ===================== */
  const S = {
    questoes: [], porId: new Map(), materias: [],
    respostas: LS.get(K.resp, []),
    ultimaMap: null,
    sessao: LS.get(K.sess, null),
    view: 'filtros',
    filtro: { materia: '', assuntos: new Set(), status: 'todas', ordem: 'seq' },
    stats: { periodo: 'dia', anchor: new Date() },
    user: null,
  };

  const salvarResp = () => { LS.set(K.resp, S.respostas); S.ultimaMap = null; };
  const salvarSessao = () => (S.sessao ? LS.set(K.sess, S.sessao) : LS.del(K.sess));
  function ultima() {
    if (!S.ultimaMap) {
      const m = new Map();
      [...S.respostas].sort((a, b) => (a.ts < b.ts ? -1 : 1)).forEach((r) => m.set(r.question_id, r));
      S.ultimaMap = m;
    }
    return S.ultimaMap;
  }

  /* ===================== Carga dos dados ===================== */
  async function carregar() {
    try {
      const r = await fetch('data/questoes.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      S.questoes = Array.isArray(j) ? j : j.questoes || [];
    } catch (e) {
      const el = $('#erroCarga');
      el.hidden = false;
      el.innerHTML = 'Não foi possível carregar <code>data/questoes.json</code>. Rode <code>node importar.js</code> e abra o app por um servidor (GitHub Pages ou <code>python3 -m http.server</code>), não direto do arquivo.';
      return;
    }
    S.porId = new Map(S.questoes.map((q) => [q.uid, q]));
    const mm = new Map();
    for (const q of S.questoes) {
      if (!mm.has(q.materia)) mm.set(q.materia, new Map());
      const am = mm.get(q.materia);
      am.set(q.assunto, (am.get(q.assunto) || 0) + 1);
    }
    S.materias = [...mm].map(([nome, am]) => ({ nome, assuntos: [...am].map(([a, n]) => ({ nome: a, n })) }));

    if (S.sessao) {
      S.sessao.ids = (S.sessao.ids || []).filter((id) => S.porId.has(id));
      if (!S.sessao.ids.length) S.sessao = null;
      else S.sessao.idx = Math.min(S.sessao.idx || 0, S.sessao.ids.length);
      salvarSessao();
    }
  }

  /* ===================== Navegação entre telas ===================== */
  function mostrar(view) {
    S.view = view;
    ['filtros', 'sessao', 'stats'].forEach((v) => { $('#view-' + v).hidden = v !== view; });
    $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('#nav [data-view=sessao]').hidden = !S.sessao;
    if (view === 'filtros') renderFiltros();
    if (view === 'sessao') renderSessao();
    if (view === 'stats') renderStats();
    window.scrollTo(0, 0);
  }

  /* ===================== Filtros ===================== */
  function assuntosVisiveis() {
    const m = S.filtro.materia;
    return S.materias.filter((x) => !m || x.nome === m)
      .flatMap((x) => x.assuntos.map((a) => ({ materia: x.nome, ...a })));
  }
  function passaStatus(q) {
    const st = S.filtro.status;
    if (st === 'todas') return true;
    const u = ultima().get(q.uid);
    if (st === 'nao') return !u;
    if (st === 'erradas') return !!u && u.acertou === false;
    return true;
  }
  function contagens() {
    const c = new Map();
    for (const q of S.questoes) if (passaStatus(q)) {
      const k = chave(q.materia, q.assunto);
      c.set(k, (c.get(k) || 0) + 1);
    }
    return c;
  }
  function selecionarTodosVisiveis() {
    S.filtro.assuntos = new Set(assuntosVisiveis().map((a) => chave(a.materia, a.nome)));
  }

  function renderFiltros() {
    const sel = $('#selMateria');
    sel.innerHTML = '<option value="">Todas as matérias</option>' +
      S.materias.map((m) => `<option value="${esc(m.nome)}">${esc(m.nome)}</option>`).join('');
    sel.value = S.filtro.materia;

    const cont = contagens();
    const vis = assuntosVisiveis();
    let html = '';
    let grupo = null;
    for (const a of vis) {
      if (!S.filtro.materia && a.materia !== grupo) { grupo = a.materia; html += `<div class="grupo">${esc(grupo)}</div>`; }
      const k = chave(a.materia, a.nome);
      const n = cont.get(k) || 0;
      html += `<label class="item"><input type="checkbox" data-k="${esc(k)}" ${S.filtro.assuntos.has(k) ? 'checked' : ''}>
        <span class="nome">${esc(a.nome)}</span><span class="qtd">${n}</span></label>`;
    }
    $('#listaAssuntos').innerHTML = html || '<p class="vazio">Nenhuma questão carregada.</p>';
    atualizarResumo(cont);
    $('#btnContinuar').hidden = !S.sessao;
  }

  function atualizarResumo(cont = contagens()) {
    const vis = assuntosVisiveis();
    const marcados = vis.filter((a) => S.filtro.assuntos.has(chave(a.materia, a.nome)));
    const total = marcados.reduce((s, a) => s + (cont.get(chave(a.materia, a.nome)) || 0), 0);
    $('#chkTodos').checked = vis.length > 0 && marcados.length === vis.length;
    $('#chkTodos').indeterminate = marcados.length > 0 && marcados.length < vis.length;
    $('#resumoSel').textContent = total === 1 ? '1 questão selecionada' : `${total} questões selecionadas`;
    $('#btnIniciar').disabled = total === 0;
  }

  function iniciar() {
    const f = S.filtro;
    const qs = S.questoes.filter((q) =>
      (!f.materia || q.materia === f.materia) && f.assuntos.has(chave(q.materia, q.assunto)) && passaStatus(q));
    if (!qs.length) return;
    let ids = qs.map((q) => q.uid);
    if (f.ordem === 'rand') shuffle(ids);
    S.sessao = { ids, idx: 0, respostas: {}, reveladas: {} };
    salvarSessao();
    mostrar('sessao');
  }

  function bindFiltros() {
    $('#selMateria').addEventListener('change', (e) => {
      S.filtro.materia = e.target.value;
      selecionarTodosVisiveis();
      renderFiltros();
    });
    $('#chkTodos').addEventListener('change', (e) => {
      const vis = assuntosVisiveis().map((a) => chave(a.materia, a.nome));
      if (e.target.checked) vis.forEach((k) => S.filtro.assuntos.add(k));
      else vis.forEach((k) => S.filtro.assuntos.delete(k));
      renderFiltros();
    });
    $('#listaAssuntos').addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      e.target.checked ? S.filtro.assuntos.add(k) : S.filtro.assuntos.delete(k);
      atualizarResumo();
    });
    $$('input[name=status]').forEach((r) => r.addEventListener('change', () => { S.filtro.status = r.value; renderFiltros(); }));
    $$('input[name=ordem]').forEach((r) => r.addEventListener('change', () => { S.filtro.ordem = r.value; }));
    $('#btnIniciar').addEventListener('click', iniciar);
    $('#btnContinuar').addEventListener('click', () => mostrar('sessao'));
  }

  /* ===================== Sessão de resolução ===================== */
  function atual() {
    const s = S.sessao;
    return s && s.idx < s.ids.length ? S.porId.get(s.ids[s.idx]) : null;
  }

  function resolucaoHTML(q) {
    const p = [];
    if (q.videoUrl) p.push(`<a class="btn btn-video" href="${esc(q.videoUrl)}" target="_blank" rel="noopener">▶ Resolução em vídeo</a>`);
    if (q.resolucaoHtml) p.push(`<details class="resol"><summary>Resolução textual</summary><div class="conteudo">${q.resolucaoHtml}</div></details>`);
    if (!p.length) p.push('<p class="muted">Esta questão não tem resolução cadastrada.</p>');
    return `<div class="pos">${p.join('')}</div>`;
  }

  function renderSessao() {
    const el = $('#sessaoConteudo');
    const s = S.sessao;
    if (!s) { el.innerHTML = '<p class="vazio">Nenhuma sessão em andamento. Escolha os filtros e inicie.</p>'; return; }
    if (s.idx >= s.ids.length) { renderFim(el); return; }

    const q = atual();
    const total = s.ids.length;
    const n = s.idx + 1;
    const r = s.respostas[q.uid];
    const nResp = Object.keys(s.respostas).length;
    const nAc = Object.values(s.respostas).filter((x) => x.acertou).length;

    let corpo = '';
    if (q.tipo === 'objetiva') {
      corpo = `<div class="alts ${r ? 'travada' : ''}">` + q.alternativas.map((a) => {
        let cls = 'alt';
        if (r) {
          if (a.letra === q.correta) cls += ' correta';
          else if (a.letra === r.letra) cls += ' errada';
        }
        return `<div class="${cls}" role="button" tabindex="0" data-letra="${esc(a.letra)}">
          <span class="letra">${esc(a.letra)}</span><div class="txt conteudo">${a.html}</div></div>`;
      }).join('') + '</div>';
      if (r) {
        if (!q.correta) corpo += '<div class="feedback neutro">Gabarito não identificado nesta questão.</div>';
        else corpo += r.acertou
          ? '<div class="feedback ok">✔ Você acertou!</div>'
          : `<div class="feedback bad">✘ Você errou. Gabarito: ${esc(q.correta)}</div>`;
        corpo += resolucaoHTML(q);
      }
    } else {
      const rev = s.reveladas[q.uid];
      if (!rev) {
        corpo = '<button class="btn primary" data-acao="revelar">Ver resolução</button>';
      } else {
        corpo = resolucaoHTML(q);
        if (r) corpo += `<div class="feedback ${r.acertou ? 'ok' : 'bad'}">${r.acertou ? '✔ Marcada como acerto' : '✘ Marcada como erro'}</div>`;
        else corpo += `<div class="autoaval"><span>Como você se saiu?</span>
          <button class="btn" data-acao="acertei">Acertei</button><button class="btn" data-acao="errei">Errei</button></div>`;
      }
    }

    el.innerHTML = `
      <div class="progress-head"><strong>Questão ${n} de ${total}</strong>
        <span class="muted">${nResp} respondidas, ${nAc} acertos</span></div>
      <div class="bar"><i style="width:${(n / total * 100).toFixed(1)}%"></i></div>
      <article class="card questao">
        <div class="q-meta"><span class="chip">${esc(q.materia)}</span><span class="chip">${esc(q.assunto)}</span>
          ${q.subtopico ? `<span class="chip">${esc(q.subtopico)}</span>` : ''}
          <span class="muted">${esc(q.titulo)}</span></div>
        <div class="conteudo">${q.enunciado}</div>
        ${corpo}
      </article>
      <p class="dica">Atalhos: letras A–E para responder, ← → para navegar</p>
      <div class="navbar">
        <button class="btn" data-acao="ant" ${s.idx === 0 ? 'disabled' : ''}>← Anterior</button>
        <button class="btn" data-acao="filtros">Filtros</button>
        <button class="btn primary" data-acao="prox">${n === total ? 'Finalizar' : 'Próxima →'}</button>
      </div>`;
  }

  function renderFim(el) {
    const s = S.sessao;
    const resp = Object.values(s.respostas);
    const ac = resp.filter((x) => x.acertou).length;
    const pct = resp.length ? (ac / resp.length) * 100 : 0;
    el.innerHTML = `<div class="card fim">
      <h2>Sessão concluída</h2>
      <div class="big">${fmtPct(pct)}</div>
      <p class="muted">${ac} acertos em ${resp.length} respondidas, de ${s.ids.length} questões</p>
      <div class="linha-btns">
        <button class="btn" data-acao="revisar">Revisar do início</button>
        <button class="btn primary" data-acao="filtros">Nova sessão</button>
      </div></div>`;
  }

  function registrar(q, letra, acertou) {
    S.respostas.push({ id: uuid(), ts: new Date().toISOString(), question_id: q.uid, materia: q.materia, assunto: q.assunto, acertou, resposta: letra, synced: false });
    salvarResp();
    agendarSync();
  }

  function responder(letra) {
    const q = atual(); const s = S.sessao;
    if (!q || q.tipo !== 'objetiva' || s.respostas[q.uid]) return;
    if (!q.alternativas.some((a) => a.letra === letra)) return;
    if (!q.correta) {
      s.respostas[q.uid] = { letra, acertou: null };
    } else {
      const acertou = letra === q.correta;
      s.respostas[q.uid] = { letra, acertou };
      registrar(q, letra, acertou);
    }
    salvarSessao();
    rerender();
  }

  function autoavaliar(acertou) {
    const q = atual(); const s = S.sessao;
    if (!q || q.tipo !== 'discursiva' || s.respostas[q.uid]) return;
    s.respostas[q.uid] = { letra: null, acertou };
    registrar(q, null, acertou);
    salvarSessao();
    rerender();
  }

  function rerender() {
    const y = window.scrollY;
    renderSessao();
    window.scrollTo(0, y);
  }

  function ir(delta) {
    const s = S.sessao;
    if (!s) return;
    const novo = s.idx + delta;
    if (novo < 0 || novo > s.ids.length) return;
    s.idx = novo;
    salvarSessao();
    renderSessao();
    window.scrollTo(0, 0);
  }

  function bindSessao() {
    const el = $('#sessaoConteudo');
    el.addEventListener('click', (e) => {
      const alt = e.target.closest('.alt');
      if (alt && !e.target.closest('a')) { responder(alt.dataset.letra); return; }
      const b = e.target.closest('[data-acao]');
      if (!b) return;
      switch (b.dataset.acao) {
        case 'prox': ir(1); break;
        case 'ant': ir(-1); break;
        case 'filtros': mostrar('filtros'); break;
        case 'revisar': S.sessao.idx = 0; salvarSessao(); renderSessao(); break;
        case 'revelar': { const q = atual(); S.sessao.reveladas[q.uid] = true; salvarSessao(); rerender(); break; }
        case 'acertei': autoavaliar(true); break;
        case 'errei': autoavaliar(false); break;
      }
    });
    el.addEventListener('keydown', (e) => {
      const alt = e.target.closest && e.target.closest('.alt');
      if (alt && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); responder(alt.dataset.letra); }
    });

    document.addEventListener('keydown', (e) => {
      if (S.view !== 'sessao' || $('#dlgAuth').open) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(-1); }
      else if (/^[a-zA-Z]$/.test(e.key)) responder(e.key.toUpperCase());
    });
  }

  /* ===================== Estatísticas ===================== */
  function intervalo(periodo, ref) {
    const y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate();
    if (periodo === 'dia') return [new Date(y, m, d), new Date(y, m, d + 1)];
    if (periodo === 'semana') { const dow = (ref.getDay() + 6) % 7; return [new Date(y, m, d - dow), new Date(y, m, d - dow + 7)]; }
    if (periodo === 'mes') return [new Date(y, m, 1), new Date(y, m + 1, 1)];
    return [new Date(y, 0, 1), new Date(y + 1, 0, 1)];
  }
  function rotuloPeriodo(periodo, [ini, fim]) {
    const f = (d, o) => d.toLocaleDateString('pt-BR', o);
    if (periodo === 'dia') return f(ini, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (periodo === 'semana') return `${f(ini, { day: 'numeric', month: 'short' })} a ${f(new Date(fim - 1), { day: 'numeric', month: 'short', year: 'numeric' })}`;
    if (periodo === 'mes') return f(ini, { month: 'long', year: 'numeric' });
    return String(ini.getFullYear());
  }
  function deslocar(delta) {
    const { periodo } = S.stats;
    const [ini] = intervalo(periodo, S.stats.anchor);
    const y = ini.getFullYear(), m = ini.getMonth(), d = ini.getDate();
    S.stats.anchor =
      periodo === 'dia' ? new Date(y, m, d + delta)
      : periodo === 'semana' ? new Date(y, m, d + 7 * delta)
      : periodo === 'mes' ? new Date(y, m + delta, 1)
      : new Date(y + delta, 0, 1);
    renderStats();
  }

  function agrupar(lista, chaveFn) {
    const g = new Map();
    for (const r of lista) {
      const k = chaveFn(r);
      const o = g.get(k.id) || { ...k, total: 0, ac: 0 };
      o.total++; if (r.acertou) o.ac++;
      g.set(k.id, o);
    }
    return [...g.values()]
      .map((o) => ({ ...o, pct: (o.ac / o.total) * 100 }))
      .sort((a, b) => b.pct - a.pct || b.total - a.total);
  }
  function rankHTML(titulo, itens, comMateria) {
    if (!itens.length) return '';
    return `<div class="card rank"><h2>${titulo}</h2>` + itens.map((o) => {
      const cls = o.pct >= 70 ? '' : o.pct >= 50 ? 'mid' : 'low';
      return `<div class="rank-row">
        <div class="rk-name">${esc(o.nome)}${comMateria ? `<small>${esc(o.materia)}</small>` : ''}</div>
        <div class="rk-bar"><i class="${cls}" style="width:${o.pct.toFixed(1)}%"></i></div>
        <div class="rk-num">${fmtPct(o.pct)} <small>${o.ac}/${o.total}</small></div></div>`;
    }).join('') + '</div>';
  }

  function renderStats() {
    const { periodo, anchor } = S.stats;
    $$('#segPeriodo button').forEach((b) => b.classList.toggle('on', b.dataset.p === periodo));
    const [ini, fim] = intervalo(periodo, anchor);
    $('#perLabel').textContent = rotuloPeriodo(periodo, [ini, fim]);
    $('#perNext').disabled = fim > new Date();

    const lista = S.respostas.filter((r) => { const t = new Date(r.ts); return t >= ini && t < fim; });
    const total = lista.length;
    const ac = lista.filter((r) => r.acertou).length;
    const er = total - ac;
    const el = $('#statsConteudo');
    if (!total) { el.innerHTML = '<div class="card vazio">Nenhuma questão respondida neste período.</div>'; return; }

    const porMateria = agrupar(lista, (r) => ({ id: r.materia, nome: r.materia }));
    const porAssunto = agrupar(lista, (r) => ({ id: chave(r.materia, r.assunto), nome: r.assunto, materia: r.materia }));
    el.innerHTML = `
      <div class="numeros">
        <div class="card"><div class="v">${total}</div><div class="muted">Respondidas</div></div>
        <div class="card ok"><div class="v">${ac}</div><div class="muted">Acertos</div></div>
        <div class="card bad"><div class="v">${er}</div><div class="muted">Erros</div></div>
        <div class="card"><div class="v">${fmtPct((ac / total) * 100)}</div><div class="muted">Aproveitamento</div></div>
      </div>
      ${rankHTML('Desempenho por matéria', porMateria, false)}
      ${rankHTML('Desempenho por assunto', porAssunto, true)}`;
  }

  function bindStats() {
    $('#segPeriodo').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      S.stats.periodo = b.dataset.p;
      S.stats.anchor = new Date();
      renderStats();
    });
    $('#perPrev').addEventListener('click', () => deslocar(-1));
    $('#perNext').addEventListener('click', () => deslocar(1));
  }

  /* ===================== Supabase: Auth + sincronização ===================== */
  const SB = (CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase)
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY)
    : null;
  let sincronizando = false, sincDeNovo = false, timerSync = null;

  function statusSync(tipo, txt) {
    const el = $('#syncStatus');
    if (!SB) return;
    el.hidden = false;
    el.className = 'sync ' + (tipo || '');
    el.textContent = txt;
  }
  function pendentes() { return S.respostas.filter((r) => !r.synced); }
  function atualizarStatusIdle() {
    if (!S.user) { statusSync('', pendentes().length ? 'Somente neste aparelho' : 'Sem login'); return; }
    const p = pendentes().length;
    statusSync(p ? '' : 'ok', p ? `${p} pendente${p > 1 ? 's' : ''}` : 'Sincronizado');
  }

  const paraLinha = (r) => ({ id: r.id, question_id: r.question_id, materia: r.materia, assunto: r.assunto, acertou: r.acertou, resposta: r.resposta, respondida_em: r.ts });

  async function enviar() {
    const pend = pendentes();
    for (let i = 0; i < pend.length; i += 500) {
      const parte = pend.slice(i, i + 500);
      const { error } = await SB.from('respostas').upsert(parte.map(paraLinha), { onConflict: 'id' });
      if (error) throw error;
      parte.forEach((r) => { r.synced = true; });
      salvarResp();
    }
  }
  async function baixar() {
    const todas = [];
    const tam = 1000;
    for (let from = 0; ; from += tam) {
      const { data, error } = await SB.from('respostas')
        .select('id,question_id,materia,assunto,acertou,resposta,respondida_em')
        .order('respondida_em', { ascending: true }).order('id', { ascending: true })
        .range(from, from + tam - 1);
      if (error) throw error;
      todas.push(...data);
      if (data.length < tam) break;
    }
    const mapa = new Map(S.respostas.map((r) => [r.id, r]));
    for (const d of todas) {
      mapa.set(d.id, { id: d.id, ts: new Date(d.respondida_em).toISOString(), question_id: d.question_id, materia: d.materia, assunto: d.assunto, acertou: d.acertou, resposta: d.resposta, synced: true });
    }
    S.respostas = [...mapa.values()].sort((a, b) => (a.ts < b.ts ? -1 : 1));
    salvarResp();
  }

  async function sincronizar() {
    if (!SB || !S.user) return;
    if (sincronizando) { sincDeNovo = true; return; }
    sincronizando = true;
    statusSync('', 'Sincronizando…');
    try {
      await enviar();
      await baixar();
      atualizarStatusIdle();
      if (S.view === 'stats') renderStats();
      if (S.view === 'filtros') renderFiltros();
    } catch (e) {
      console.error('Sync:', e);
      statusSync('err', navigator.onLine ? 'Erro ao sincronizar' : 'Offline, sincroniza depois');
    } finally {
      sincronizando = false;
      if (sincDeNovo) { sincDeNovo = false; sincronizar(); }
    }
  }
  function agendarSync() {
    if (!SB) return;
    atualizarStatusIdle();
    if (!S.user) return;
    clearTimeout(timerSync);
    timerSync = setTimeout(sincronizar, 800);
  }

  function atualizarAuthUI() {
    const b = $('#btnAuth');
    if (!SB) { b.hidden = true; $('#syncStatus').hidden = true; return; }
    b.hidden = false;
    b.textContent = S.user ? 'Sair' : 'Entrar';
    b.title = S.user ? S.user.email : '';
    atualizarStatusIdle();
  }
  function definirUsuario(u) {
    const mudou = (u && u.id) !== (S.user && S.user.id);
    S.user = u;
    atualizarAuthUI();
    if (mudou && u) { $('#dlgAuth').open && $('#dlgAuth').close(); sincronizar(); }
  }

  async function sair() {
    clearTimeout(timerSync);
    try { await enviar(); } catch { /* offline: tratado abaixo */ }
    if (pendentes().length && !confirm('Há respostas que ainda não foram enviadas à nuvem e serão perdidas se você sair agora. Sair mesmo assim?')) return;
    await SB.auth.signOut();
    S.respostas = [];           // o cache local pertence à conta que saiu; os dados seguem na nuvem
    salvarResp();
    S.user = null;
    atualizarAuthUI();
    if (S.view === 'stats') renderStats();
    if (S.view === 'filtros') renderFiltros();
  }

  function msgAuth(txt, tipo) { const m = $('#authMsg'); m.textContent = txt; m.className = 'msg ' + (tipo || ''); }
  const traduzErro = (e) => {
    const t = (e && e.message) || '';
    if (/Invalid login/i.test(t)) return 'E-mail ou senha incorretos.';
    if (/already registered/i.test(t)) return 'Este e-mail já tem conta. Use "Entrar".';
    if (/Password should/i.test(t)) return 'A senha precisa ter ao menos 6 caracteres.';
    if (/Email not confirmed/i.test(t)) return 'Confirme seu e-mail pelo link que enviamos e tente de novo.';
    if (/rate limit/i.test(t)) return 'Muitas tentativas. Aguarde alguns minutos.';
    return t || 'Algo deu errado. Tente novamente.';
  };

  function bindAuth() {
    if (!SB) return;
    const dlg = $('#dlgAuth');
    const redirect = location.origin + location.pathname;
    $('#btnAuth').addEventListener('click', () => { if (S.user) sair(); else { msgAuth(''); dlg.showModal(); } });
    $('#btnFecharAuth').addEventListener('click', () => dlg.close());
    $('#formAuth').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#authEmail').value.trim(), password = $('#authSenha').value;
      if (!password) { msgAuth('Digite a senha ou use o link de acesso por e-mail.', 'err'); return; }
      msgAuth('Entrando…');
      const { error } = await SB.auth.signInWithPassword({ email, password });
      if (error) msgAuth(traduzErro(error), 'err');
    });
    $('#btnCriar').addEventListener('click', async () => {
      const email = $('#authEmail').value.trim(), password = $('#authSenha').value;
      if (!email || password.length < 6) { msgAuth('Informe e-mail e uma senha de ao menos 6 caracteres.', 'err'); return; }
      msgAuth('Criando conta…');
      const { data, error } = await SB.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
      if (error) { msgAuth(traduzErro(error), 'err'); return; }
      if (!data.session) msgAuth('Conta criada. Confirme o e-mail que enviamos e volte para entrar.', 'ok');
    });
    $('#btnMagico').addEventListener('click', async () => {
      const email = $('#authEmail').value.trim();
      if (!email) { msgAuth('Informe seu e-mail.', 'err'); return; }
      msgAuth('Enviando…');
      const { error } = await SB.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
      if (error) msgAuth(traduzErro(error), 'err');
      else msgAuth('Link enviado. Abra o e-mail neste aparelho para entrar.', 'ok');
    });

    SB.auth.getSession().then(({ data }) => definirUsuario(data.session ? data.session.user : null));
    // Não chamar o Supabase direto dentro do callback (evita travar o cliente).
    SB.auth.onAuthStateChange((_ev, sess) => setTimeout(() => definirUsuario(sess ? sess.user : null), 0));
    window.addEventListener('online', sincronizar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  }

  /* ===================== Tema e inicialização ===================== */
  function bindTema() {
    $('#btnTema').addEventListener('click', () => {
      const novo = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = novo;
      localStorage.setItem(K.tema, novo);
    });
  }

  async function init() {
    bindTema(); bindFiltros(); bindSessao(); bindStats(); bindAuth();
    $('#nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) mostrar(b.dataset.view); });
    atualizarAuthUI();
    await carregar();
    selecionarTodosVisiveis();
    mostrar('filtros');
  }
  init();
})();
