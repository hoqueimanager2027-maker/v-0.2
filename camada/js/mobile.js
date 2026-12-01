// =====================================================================================================
// Hóquei Manager Mobile — versão móbile independente. Corre DEPOIS do app.js e não altera nenhum módulo
// do jogo: só mexe no DOM e no browser (por isso o jogo original fica exatamente como está).
//  1. Pede ao browser para não apagar os dados do jogo (navigator.storage.persist).
//  2. Bloqueia o arrastar nativo (HTML5 drag & drop não funciona bem no iOS): nas Tácticas e nas
//     substituições toca-se no jogador e depois no lugar.
//  3. Gravações no aparelho. O jogo original só grava em FICHEIRO (o JSON tem ~10 MB e não cabe no
//     localStorage, que no Safari tem ~5 MB). Aqui o descarregamento que o jogo tenta fazer é intercetado:
//     o jogo é guardado em IndexedDB (últimas 5 gravações) e abre-se uma janela com "Exportar ficheiro"
//     (folha de partilha do iOS → Ficheiros), porque os descarregamentos automáticos falham no iOS.
//     Os botões "Carregar" passam a listar as gravações do aparelho (e "Escolher ficheiro…").
//     O carregamento reutiliza o <input type=file> do jogo, por isso o jogo não precisa de alterações.
//  4. Dica no menu inicial: o atalho do ecrã principal e o Safari têm gravações separadas.
//  5. Modo simples (por defeito) / Modo completo: botão na gaveta. O modo simples só esconde (por CSS)
//     Staff, Carreira, "Clube e treino" nas Tácticas, três separadores das Finanças e três do Mercado.
// =====================================================================================================
(function(){
  const $ = id => document.getElementById(id);
  const standalone = () => { try{ return window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches; }catch(e){ return false; } };
  const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

  // 1. armazenamento persistente
  try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{}); }catch(e){}

  // 2. sem arrastar nativo
  document.addEventListener("dragstart", e => e.preventDefault(), true);

  // 3. exportar o ficheiro de gravação
  function exportar(json, nome){
    try{
      const f = new File([json], nome, { type: "application/json" });
      if(navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share){
        navigator.share({ files: [f], title: "Gravação do Hóquei Manager Mobile" }).catch(()=>{});
        return;
      }
    }catch(e){}
    try{
      const url = origCreate(new Blob([json], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = nome;
      document.body.appendChild(a); origClick.call(a); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }catch(e){ alert("Não foi possível exportar o ficheiro neste navegador."); }
  }
  // ---- IndexedDB: últimas 5 gravações ----
  const MAX_SAVES = 5;
  function abrirBD(){
    return new Promise((res, rej) => {
      const r = indexedDB.open("hm2027_web", 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("meta", { keyPath: "id" }); d.createObjectStore("dados"); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  const fim = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
  const pedido = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  async function guardarNoAparelho(json, nome){
    const db = await abrirBD();
    const metas = await pedido(db.transaction("meta").objectStore("meta").getAll());
    const id = Date.now();
    const tx = db.transaction(["meta", "dados"], "readwrite");
    metas.filter(m => m.nome === nome).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    const resto = metas.filter(m => m.nome !== nome).sort((a, b) => b.id - a.id);
    resto.slice(MAX_SAVES - 1).forEach(m => { tx.objectStore("meta").delete(m.id); tx.objectStore("dados").delete(m.id); });
    tx.objectStore("dados").put(json, id);
    tx.objectStore("meta").put({ id, nome, tamanho: json.length });
    await fim(tx); db.close();
  }
  async function listarSaves(){
    const db = await abrirBD();
    const metas = await pedido(db.transaction("meta").objectStore("meta").getAll()); db.close();
    return metas.sort((a, b) => b.id - a.id);
  }
  async function lerSave(id){
    const db = await abrirBD();
    const txt = await pedido(db.transaction("dados").objectStore("dados").get(id)); db.close();
    return txt;
  }
  async function apagarSave(id){
    const db = await abrirBD();
    const tx = db.transaction(["meta", "dados"], "readwrite");
    tx.objectStore("meta").delete(id); tx.objectStore("dados").delete(id);
    await fim(tx); db.close();
  }
  const fmtQuando = id => { const d = new Date(id); const p = n => String(n).padStart(2, "0"); return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const fmtMB = n => (n / 1e6).toFixed(1).replace(".", ",") + " MB";

  function janela(id, html){
    let o = $(id); if(o) o.remove();
    o = document.createElement("div");
    o.id = id; o.className = "overlay"; o.style.zIndex = "1500";
    o.innerHTML = '<div class="select-card" style="max-width:560px;text-align:center;">' + html + '</div>';
    document.body.appendChild(o);
    const fechar = () => o.remove();
    o.addEventListener("click", e => { if(e.target === o) fechar(); });
    return { o, fechar };
  }
  function oferecerExportacao(json, nome, guardouNoAparelho){
    const j = janela("hmExportarSave",
      '<h2>💾 Jogo guardado</h2>' +
      (guardouNoAparelho
        ? '<p>O jogo ficou guardado neste aparelho (as últimas 5 gravações). Em <b>Carregar</b> voltas a abri-lo. Para teres também uma cópia de segurança (por exemplo, se mudares de telemóvel ou limpares os dados do Safari), exporta o ficheiro e guarda-o em Ficheiros.</p>'
        : '<p>Não foi possível guardar neste aparelho. Exporta o ficheiro e guarda-o em Ficheiros; para continuares mais tarde, usa <b>Carregar</b> e escolhe esse ficheiro.</p>') +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">' +
      '<button class="btn btn-primary" id="hmExpBtn">📤 Exportar ficheiro</button>' +
      '<button class="btn btn-ghost" id="hmExpFechar">Fechar</button></div>');
    $("hmExpBtn").addEventListener("click", () => exportar(json, nome));
    $("hmExpFechar").addEventListener("click", j.fechar);
  }
  async function janelaCarregar(){
    let lista = [];
    try{ lista = await listarSaves(); }catch(e){}
    const escolherFicheiro = () => { const i = $("loadFileInput"); if(i) i.click(); };
    if(!lista.length){ escolherFicheiro(); return; }
    const linhas = lista.map(m =>
      '<div class="hm-save-lin" data-id="' + m.id + '" style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 6px;border-top:1px solid rgba(255,255,255,.12);text-align:left;">' +
      '<div style="min-width:0"><div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + m.nome.replace(/^pista-/, "").replace(/\.json$/, "") + '</div>' +
      '<div style="font-size:13px;opacity:.7">' + fmtQuando(m.id) + ' · ' + fmtMB(m.tamanho) + '</div></div>' +
      '<div style="display:flex;gap:6px;flex:none"><button class="btn btn-primary" data-acao="abrir">Carregar</button><button class="btn btn-ghost" data-acao="apagar" aria-label="Apagar">🗑</button></div></div>').join("");
    const j = janela("hmCarregarSave",
      '<h2>📂 Carregar jogo</h2><div style="max-height:46dvh;overflow-y:auto">' + linhas + '</div>' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
      '<button class="btn btn-ghost" id="hmCarFich">📁 Escolher ficheiro…</button><button class="btn btn-ghost" id="hmCarFechar">Fechar</button></div>');
    $("hmCarFich").addEventListener("click", () => { j.fechar(); escolherFicheiro(); });
    $("hmCarFechar").addEventListener("click", j.fechar);
    j.o.addEventListener("click", async e => {
      const b = e.target.closest("button[data-acao]"); if(!b) return;
      const lin = b.closest(".hm-save-lin"), id = Number(lin.dataset.id);
      if(b.dataset.acao === "apagar"){
        if(!confirm("Apagar esta gravação do aparelho?")) return;
        try{ await apagarSave(id); }catch(er){}
        lin.remove(); if(!j.o.querySelector(".hm-save-lin")) j.fechar();
        return;
      }
      try{
        const txt = await lerSave(id), m = lista.find(x => x.id === id);
        const f = new File([txt], m.nome, { type: "application/json" });
        const inp = $("loadFileInput"), dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
        j.fechar(); inp.dispatchEvent(new Event("change", { bubbles: true }));
      }catch(er){ alert("Não foi possível abrir esta gravação."); }
    });
  }
  // os botões "Carregar" do jogo passam a abrir a lista de gravações do aparelho
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("#loadGameBtn, #menuLoadGameBtn"); if(!b) return;
    e.stopPropagation(); e.preventDefault();
    if(b.id === "loadGameBtn" && !confirm("Isto substitui o teu progresso atual pelo jogo que vais escolher. Continuar?")) return;
    janelaCarregar();
  }, true);
  // o jogo guarda com: Blob → URL.createObjectURL → <a download="pista-….json"> → a.click() → alert("Jogo guardado!…")
  const blobs = new Map();
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function(b){ const u = origCreate(b); if(b instanceof Blob) blobs.set(u, b); return u; };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    const nome = this.getAttribute("download");
    if(nome && /^pista-.*\.json$/.test(nome) && blobs.has(this.href)){
      blobs.get(this.href).text().then(txt => guardarNoAparelho(txt, nome).then(() => oferecerExportacao(txt, nome, true), () => oferecerExportacao(txt, nome, false)));
      return;
    }
    return origClick.apply(this, arguments);
  };
  const origAlert = window.alert;
  window.alert = function(msg){ if(/^Jogo guardado!/.test(String(msg))) return; return origAlert.apply(this, arguments); };

  // 4. aviso no menu inicial
  function dicaMenu(){
    const card = document.querySelector("#mainMenuOverlay .select-card");
    if(!card || card.querySelector(".hm-web-dica")) return;
    const p = document.createElement("p");
    p.className = "hm-web-dica";
    p.innerHTML = standalone()
      ? "Estás a jogar a partir do ecrã principal. As gravações ficam guardadas neste atalho (as últimas 5). Usa <b>Guardar</b> e exporta o ficheiro de vez em quando para teres cópia de segurança."
      : (ios()
          ? "Para jogares em ecrã inteiro: <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. Atenção: as gravações do atalho e as do Safari são separadas — escolhe um e fica com ele."
          : "Dica: adiciona esta página ao ecrã principal para jogares em ecrã inteiro.");
    card.appendChild(p);
  }
  dicaMenu();
  document.addEventListener("DOMContentLoaded", dicaMenu);

  // 5. Modo simples / completo
  const CHAVE_MODO = "hm2027_movel_modo";
  const lerModo = () => { try{ return localStorage.getItem(CHAVE_MODO) === "completo" ? "completo" : "simples"; }catch(e){ return "simples"; } };
  function aplicarModo(m){
    document.documentElement.classList.toggle("hm-lite", m === "simples");
    const b = $("hmModoBtn");
    if(b) b.textContent = m === "simples" ? "📱 Modo simples ⇄" : "🖥️ Modo completo ⇄";
  }
  function criarBotaoModo(){
    if($("hmModoBtn")) return;
    const ref = $("settingsBtn"); if(!ref) return;
    const b = document.createElement("button");
    b.id = "hmModoBtn"; b.className = "cm3-side-action"; b.title = "Alternar entre modo simples e modo completo";
    ref.parentNode.insertBefore(b, ref);
    b.addEventListener("click", () => {
      const novo = lerModo() === "simples" ? "completo" : "simples";
      try{ localStorage.setItem(CHAVE_MODO, novo); }catch(e){}
      aplicarModo(novo);
    });
    aplicarModo(lerModo());
  }
  aplicarModo(lerModo());
  criarBotaoModo();
  document.addEventListener("DOMContentLoaded", criarBotaoModo);
  // 6. Páginas (modo app, sem scroll): ecrãs altos são divididos em páginas com uma tira de separadores.
  //    Cada configuração indica o contentor estável (que não é recriado), o filho que o jogo recria e,
  //    por página, os seletores dos blocos que ficam visíveis. O resto é escondido por CSS.
  const PAGINAS = [
    { stable:"#resumoDash", child:".rs2", pages:[["Jogo",[".rs2-hero"]],["Competições",[".rs2-comps"]],["Mundo",[".rs2-mundo"]],["Clube",[".rs2-bottom"]]] }
  ];
  function montarPaginas(){
    const css = [];
    PAGINAS.forEach((cfg, ci) => {
      const host = document.querySelector(cfg.stable); if(!host || (host.previousElementSibling && host.previousElementSibling.classList.contains("hm-pg"))) return;
      const bar = document.createElement("div"); bar.className = "hm-pg"; bar.dataset.cfg = ci;
      cfg.pages.forEach((pg, i) => {
        const b = document.createElement("button"); b.type = "button"; b.textContent = pg[0]; b.dataset.i = i;
        b.addEventListener("click", () => { host.dataset.hmPg = i; bar.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); });
        bar.appendChild(b);
      });
      host.parentNode.insertBefore(bar, host);
      host.dataset.hmPg = "0"; bar.firstChild.classList.add("on");
    });
    if(!document.getElementById("hmPgCss")){
      PAGINAS.forEach(cfg => cfg.pages.forEach((pg, i) => {
        css.push(cfg.stable + '[data-hm-pg="' + i + '"] ' + cfg.child + ' > :not(' + pg[1].join(",") + '){display:none!important}');
      }));
      const st = document.createElement("style"); st.id = "hmPgCss"; st.textContent = css.join("\n"); document.head.appendChild(st);
    }
  }
  montarPaginas();
  document.addEventListener("DOMContentLoaded", montarPaginas);
  let _pgRaf = 0;
  new MutationObserver(() => { if(_pgRaf) return; _pgRaf = requestAnimationFrame(() => { _pgRaf = 0; montarPaginas(); }); }).observe(document.documentElement, { childList:true, subtree:true });
  // 7. Paginação automática de ecrãs altos: agrupa os blocos (cada título ".eyebrow" abre um bloco) em páginas
  //    que cabem na altura disponível; mostra uma tira com as páginas. Se um bloco sozinho for mais alto
  //    do que o ecrã, essa página desliza dentro da sua caixa (sem barra visível).
  const AUTO = ["#viewDirecao .subtab-pane", "#viewFinancas .subtab-pane", "#viewTaticas .subtab-pane"];
  const curAuto = new WeakMap();
  function etiqueta(el, i){
    const t = el && el.textContent ? el.textContent.trim().replace(/\s+/g, " ") : "";
    return t ? (t.length > 20 ? t.slice(0, 19).replace(/[ ,·—-]+$/, "") + "…" : t) : String(i + 1);
  }
  function repaginar(host){
    if(!host || !host.offsetParent) return;
    const antes = host.previousElementSibling;
    if(antes && antes.classList.contains("hm-auto")) antes.remove();
    host.querySelectorAll(":scope > .hm-off").forEach(e => e.classList.remove("hm-off"));
    host.style.position = "relative"; host.classList.add("hm-autohost");
    const kids = [...host.children].filter(e => getComputedStyle(e).display !== "none");
    if(!kids.length) return;
    const ehTitulo = e => e.classList.contains("eyebrow") || e.classList.contains("section-label");
    const secs = [];
    kids.forEach(e => { if(!secs.length || ehTitulo(e)) secs.push({ els: [e] }); else secs[secs.length - 1].els.push(e); });
    // reservar espaço da tira antes de medir
    const bar = document.createElement("div"); bar.className = "hm-pg hm-auto";
    const ph = document.createElement("button"); ph.type = "button"; ph.textContent = "•"; bar.appendChild(ph);
    host.parentNode.insertBefore(bar, host);
    const disp = host.clientHeight;
    secs.forEach(sc => {
      const a = sc.els[0], z = sc.els[sc.els.length - 1];
      sc.h = (z.offsetTop + z.offsetHeight) - a.offsetTop + 6;
    });
    // blocos mais altos do que o ecrã: partem-se em unidades (um filho de cada vez); o título fica na primeira
    const unidades = [];
    secs.forEach(sc => {
      if(sc.h > disp && sc.els.length > 1){
        sc.els.forEach((e, k) => unidades.push({ els: [e], h: e.offsetHeight + 6, titulo: k === 0 ? e : null, cont: k > 0 }));
      } else unidades.push(sc);
    });
    secs.length = 0; unidades.forEach(u => secs.push(u));
    const pages = []; let cur = null, used = 0;
    secs.forEach(sc => {
      if(sc.cont && cur && used + sc.h <= disp){ cur.secs.push(sc); used += sc.h; return; }
      if(!cur || used + sc.h > disp){
        let lab;
        if(ehTitulo(sc.els[0])) lab = etiqueta(sc.els[0], pages.length);
        else if(pages.length){ const base = pages[pages.length - 1]; base.n = (base.n || 1); lab = base.label.replace(/ \d+$/, "") + " " + (base.n + 1); }
        else lab = "Resumo";
        cur = { secs: [], label: lab, n: ehTitulo(sc.els[0]) ? 1 : ((pages.length && pages[pages.length - 1].n || 1) + 1) }; pages.push(cur); used = 0;
      }
      cur.secs.push(sc); used += sc.h;
    });
    host._hmDbg = { disp, secs: secs.map(sc => sc.h), pages: pages.length };
    if(pages.length < 2){ bar.remove(); return; }
    // se a primeira página for só o bloco sem título, rotula-a de "Resumo"
    bar.textContent = "";
    let idx = Math.min(curAuto.get(host) || 0, pages.length - 1);
    const mostrar = i => {
      idx = i; curAuto.set(host, i);
      pages.forEach((pg, k) => pg.secs.forEach(sc => sc.els.forEach(e => e.classList.toggle("hm-off", k !== i))));
      bar.querySelectorAll("button").forEach((b, k) => b.classList.toggle("on", k === i));
      host.scrollTop = 0;
    };
    pages.forEach((pg, k) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = pg.label;
      b.addEventListener("click", () => mostrar(k)); bar.appendChild(b);
    });
    mostrar(idx);
  }
  let _autoT = 0;
  function agendarAuto(){
    clearTimeout(_autoT);
    _autoT = setTimeout(() => AUTO.forEach(sel => document.querySelectorAll(sel).forEach(repaginar)), 120);
  }
  const obsAuto = new MutationObserver(m => {
    // ignorar alterações causadas pela própria paginação (classes) — só interessam filhos novos
    if(m.some(x => x.type === "childList")) agendarAuto();
  });
  function ligarAuto(){
    AUTO.forEach(sel => document.querySelectorAll(sel).forEach(h => { if(!h._hmObs){ h._hmObs = true; obsAuto.observe(h, { childList: true, subtree: true }); } }));
    agendarAuto();
  }
  ligarAuto();
  document.addEventListener("DOMContentLoaded", ligarAuto);
  new MutationObserver(() => ligarAuto()).observe(document.body || document.documentElement, { attributes: true, subtree: true, attributeFilter: ["class"] });
  window.addEventListener("resize", agendarAuto);
})();
