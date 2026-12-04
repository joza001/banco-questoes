#!/usr/bin/env node
/**
 * importar.js — converte as questões em HTML para data/questoes.json
 *
 * Uso (sem dependências, Node 16+):
 *   node importar.js                      -> usa a pasta padrão abaixo
 *   node importar.js "/outra/pasta/base"  -> usa outra pasta base
 *
 * Estrutura esperada:
 *   <BASE>/<Matéria>/<Assunto>/Questões/*.html
 *
 *   - Se houver mais de um .html em "Questões", todos são importados e o nome do
 *     arquivo vira o "subtópico" da questão.
 *   - Imagens com caminho local (<img src="...">) são copiadas para data/img/ e o
 *     caminho é reescrito. Imagens base64 e http(s) ficam como estão.
 *   - O identificador único (uid) de cada questão combina o ID original com um hash
 *     de matéria/assunto/arquivo, então o mesmo ID em listas diferentes não colide.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE = process.argv[2] || '/home/jozadaque/Área de Trabalho/Questões Estrat';
const OUT_DIR = path.join(__dirname, 'data');
const OUT_JSON = path.join(OUT_DIR, 'questoes.json');
const IMG_DIR = path.join(OUT_DIR, 'img');
const IGNORAR_MATERIAS = new Set(['infectologia']);

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const subdirs = (p) =>
  fs.readdirSync(p, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort(collator.compare);

function htmlFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => collator.compare(a.name, b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...htmlFiles(full));
    else if (/\.html?$/i.test(e.name)) out.push(full);
  }
  return out;
}

const decodeEntities = (s) =>
  s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const textOf = (html) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Extrai o bloco balanceado que começa na primeira ocorrência de openRe. */
function extractBlock(html, openRe) {
  const m = openRe.exec(html);
  if (!m) return null;
  const tag = /^<\s*([a-z0-9]+)/i.exec(m[0])[1].toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = m.index + m[0].length;
  let depth = 1;
  let r;
  while ((r = re.exec(html))) {
    if (r[1]) depth--;
    else if (!/\/\s*>$/.test(r[0])) depth++;
    if (depth === 0) {
      return { start: m.index, end: re.lastIndex, inner: html.slice(m.index + m[0].length, r.index) };
    }
  }
  return null;
}
const cut = (html, b) => html.slice(0, b.start) + html.slice(b.end);

const sanitize = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');

let imgCopiadas = 0;
let imgFaltando = 0;
function processImages(html, fileDir) {
  return html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2/gi, (all, pre, q, src) => {
    if (/^(data:|https?:|\/\/)/i.test(src)) return all;
    let p = src.replace(/^file:\/\//i, '');
    try { p = decodeURIComponent(p); } catch { /* mantém */ }
    const abs = path.isAbsolute(p) ? p : path.resolve(fileDir, p);
    if (!fs.existsSync(abs)) { imgFaltando++; console.warn(`  ! imagem não encontrada: ${src}`); return all; }
    fs.mkdirSync(IMG_DIR, { recursive: true });
    const nome = sha1(abs).slice(0, 10) + '-' + path.basename(abs).replace(/[^\w.\-]+/g, '_');
    const dest = path.join(IMG_DIR, nome);
    if (!fs.existsSync(dest)) { fs.copyFileSync(abs, dest); imgCopiadas++; }
    return `${pre}${q}data/img/${nome}${q}`;
  });
}

const STATEMENT_RE = /<div\b[^>]*class\s*=\s*["'][^"']*\bstatement\b[^"']*["'][^>]*>/i;
const DETAILS_RE = /<details\b[^>]*>/i;
const CORRETA_RE = /<(?:strong|b)>\s*\(\s*Correta\s*\)\s*<\/(?:strong|b)>|\(\s*Correta\s*\)/gi;
const LETRA_RE = /^\s*<(?:strong|b)>\s*\(?\s*([A-Za-z])\s*[).\-:]?\s*<\/(?:strong|b)>\s*/;

function parseArticle(art, ctx, ordem) {
  const h3 = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(art);
  const titulo = h3 ? textOf(h3[1]) : `Questão ${ordem}`;
  const mt = /Quest[aã]o\s+(\S+)\s*-\s*ID\s+(\S+)/i.exec(titulo);
  const numero = mt ? mt[1] : String(ordem);
  const idOriginal = mt ? mt[2] : numero;

  let rest = art.replace(h3 ? h3[0] : '', '');
  const st = extractBlock(rest, STATEMENT_RE);
  const enunciado = st ? st.inner.trim() : '';
  if (st) rest = cut(rest, st);

  const det = extractBlock(rest, DETAILS_RE);
  let resolucao = null;
  if (det) {
    resolucao = det.inner.replace(/<summary[\s\S]*?<\/summary>/i, '').trim() || null;
    rest = cut(rest, det);
  }

  // Alternativas
  const alternativas = [];
  let correta = null;
  const ol = /<ol\b[^>]*>([\s\S]*?)<\/ol>/i.exec(rest);
  if (ol) {
    const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let m;
    let i = 0;
    while ((m = liRe.exec(ol[1]))) {
      let inner = m[1];
      const marcada = CORRETA_RE.test(inner);
      CORRETA_RE.lastIndex = 0;
      inner = inner.replace(CORRETA_RE, '');
      CORRETA_RE.lastIndex = 0;
      const lm = LETRA_RE.exec(inner);
      const letra = lm ? lm[1].toUpperCase() : String.fromCharCode(65 + i);
      if (lm) inner = inner.slice(lm[0].length);
      inner = inner.replace(/(\s|<br\s*\/?>|&nbsp;)+$/gi, '').trim();
      alternativas.push({ letra, html: inner });
      if (marcada && !correta) correta = letra;
      i++;
    }
  }
  const tipo = alternativas.length ? 'objetiva' : 'discursiva';

  // Vídeo (prefere link cujo texto menciona "video")
  let videoUrl = null;
  const aRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let a;
  let primeiro = null;
  while ((a = aRe.exec(rest))) {
    if (!primeiro) primeiro = a[1];
    if (/v[ií]deo/i.test(textOf(a[2]))) { videoUrl = a[1]; break; }
  }
  if (!videoUrl) videoUrl = primeiro;

  const fix = (h) => (h ? processImages(sanitize(h), ctx.dir) : h);
  return {
    id: idOriginal,
    numero,
    titulo,
    materia: ctx.materia,
    assunto: ctx.assunto,
    subtopico: ctx.subtopico,
    arquivo: ctx.arquivoRel,
    tipo,
    enunciado: fix(enunciado),
    alternativas: alternativas.map((x) => ({ letra: x.letra, html: fix(x.html) })),
    correta,
    videoUrl,
    resolucaoHtml: fix(resolucao),
  };
}

function main() {
  if (!isDir(BASE)) {
    console.error(`Pasta base não encontrada: ${BASE}\nPasse o caminho como argumento: node importar.js "/caminho/da/pasta"`);
    process.exit(1);
  }

  let existentes = [];
  if (fs.existsSync(OUT_JSON)) {
    try {
      const atual = JSON.parse(fs.readFileSync(OUT_JSON, 'utf8'));
      existentes = Array.isArray(atual) ? atual : (atual.questoes || []);
    } catch (e) {
      console.warn('! Não foi possível ler data/questoes.json existente:', e.message);
    }
  }

  const questoesNovas = [];
  const usados = new Set(existentes.map((q) => q.uid));
  const resumo = [];

  for (const materia of subdirs(BASE)) {
    if (IGNORAR_MATERIAS.has(norm(materia))) {
      console.log(`↷ Pulando matéria já importada: ${materia}`);
      continue;
    }

    for (const assunto of subdirs(path.join(BASE, materia))) {
      const dirAssunto = path.join(BASE, materia, assunto);
      const dirQ = subdirs(dirAssunto).find((d) => norm(d) === 'questoes');
      let arquivos = dirQ ? htmlFiles(path.join(dirAssunto, dirQ)) : [];
      if (!arquivos.length) {
        arquivos = htmlFiles(dirAssunto);
        if (arquivos.length) console.warn(`! "${materia}/${assunto}": sem subpasta "Questões", usando todos os .html do assunto`);
      }
      if (!arquivos.length) { console.warn(`! "${materia}/${assunto}": nenhum .html encontrado`); continue; }

      let n = 0;
      for (const arq of arquivos) {
        const html = fs.readFileSync(arq, 'utf8');
        const subtopico = arquivos.length > 1 ? path.basename(arq).replace(/\.html?$/i, '') : null;
        const arquivoRel = path.relative(BASE, arq).split(path.sep).join('/');
        const arts = [];
        const artRe = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
        let m;
        while ((m = artRe.exec(html))) arts.push(m[1]);
        if (!arts.length) { console.warn(`  ! sem <article> em ${arquivoRel}`); continue; }

        arts.forEach((art, i) => {
          const q = parseArticle(art, { materia, assunto, subtopico, arquivoRel, dir: path.dirname(arq) }, i + 1);
          let uid = `${q.id}-${sha1([materia, assunto, arquivoRel, q.id].join('|')).slice(0, 8)}`;
          for (let k = 2; usados.has(uid); k++) uid = `${q.id}-${sha1([materia, assunto, arquivoRel, q.id].join('|')).slice(0, 8)}-${k}`;
          usados.add(uid);
          questoesNovas.push({ uid, ...q });
          n++;
        });
      }
      resumo.push(`  ${materia} / ${assunto}: ${n}`);
    }
  }

  const questoes = [...existentes, ...questoesNovas];
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const saida = { versao: 1, geradoEm: new Date().toISOString(), total: questoes.length, questoes };
  fs.writeFileSync(OUT_JSON, JSON.stringify(saida));

  const disc = questoesNovas.filter((q) => q.tipo === 'discursiva').length;
  const semGab = questoesNovas.filter((q) => q.tipo === 'objetiva' && !q.correta).length;
  console.log(resumo.join('\n') || '  (nenhuma matéria nova encontrada)');
  console.log(`\n✔ +${questoesNovas.length} novas questões adicionadas (total em data/questoes.json: ${questoes.length})`);
  console.log(`  novas discursivas: ${disc} | novas objetivas sem gabarito marcado: ${semGab}`);
  console.log(`  imagens copiadas: ${imgCopiadas} | imagens não encontradas: ${imgFaltando}`);
}

main();
