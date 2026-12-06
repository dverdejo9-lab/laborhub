import fs from 'fs';
import nodemailer from 'nodemailer';

const hoy = new Date();
const yyyy = hoy.getFullYear();
const mm = String(hoy.getMonth() + 1).padStart(2, '0');
const dd = String(hoy.getDate()).padStart(2, '0');
const fechaStr = `${yyyy}${mm}${dd}`;
const fechaLegible = `${dd}/${mm}/${yyyy}`;

const esLunes = hoy.getDay() === 1;
const ventanaHoras = esLunes ? 72 : 32;
const filtroWhen = esLunes ? 'when:3d' : 'when:1d';

const BLOQUES_TEMATICOS = [
  {
    id: 'it_545',
    nombre: '🩺 Incapacidad Temporal, Altas Médicas y 545 Días',
    regex: /incapacidad temporal|baja m[eé]dica|alta m[eé]dica|545 d[ií]as|365 d[ií]as|demora de calificaci[oó]n|pr[oó]rroga de it|impugnaci[oó]n de alta|reca[ií]da|mutua|contingencia/i
  },
  {
    id: 'ip_evi',
    nombre: '♿ Incapacidad Permanente, EVI y Reserva de Puesto',
    regex: /incapacidad permanente|gran invalidez|tribunal m[eé]dico|\bevi\b|reserva de puesto|48\.2|ineptitud sobrevenida|49\.1\.e|revisi[oó]n de grado/i
  },
  {
    id: 'despido',
    nombre: '⚖️ Despido Disciplinario, Objetivo, Nulidad e Indemnización',
    regex: /despido|nulidad|audiencia previa|expediente disciplinario|sanci[oó]n laboral|finiquito|indemnizaci[oó]n|procedente|improcedente|extinci[oó]n del contrato/i
  },
  {
    id: 'adaptacion_conciliacion',
    nombre: '🤝 Adaptación de Puesto, Conciliación y Permisos',
    regex: /adaptaci[oó]n de puesto|ajuste[s]? razonable[s]?|reubicaci[oó]n|conciliaci[oó]n|34\.8|permiso retribuido|lactancia|nacimiento y cuidado|teletrabajo|igualdad|acoso/i
  },
  {
    id: 'convenios_salario',
    nombre: '📑 Convenios Colectivos, Subrogación y Salarios',
    regex: /convenio colectivo|tablas salariales|revisi[oó]n salarial|salario m[ií]nimo|subrogaci[oó]n|sucesi[oó]n de empresa|cesi[oó]n ilegal|modificaci[oó]n sustancial|art[íi]culo 41|art\. 41|c[aá]rnicas|alimentaci[oó]n|supermercados|cooperativas|gercat/i
  },
  {
    id: 'jornada_registro',
    nombre: '⏱️ Tiempo de Trabajo, Jornada y Registro Horario',
    regex: /registro horario|control horario|jornada|horas extra|exceso de jornada|distribuci[oó]n irregular|vacaciones|desconexi[oó]n digital|calendario laboral/i
  },
  {
    id: 'jubilacion_ss',
    nombre: '🏛️ Jubilación Parcial, Cotización y Seguridad Social',
    regex: /jubilaci[oó]n parcial|contrato de relevo|jubilaci[oó]n ordinaria|pens[ií]on|cotizaci[oó]n|base reguladora|\binss\b|\btgss\b|afiliaci[oó]n|contrato formativo|alternancia|inspecci[oó]n de trabajo|prevenci[oó]n/i
  }
];

const PALABRAS_CLAVE = new RegExp(
  BLOQUES_TEMATICOS.map(b => b.regex.source).join('|') + '|trabajo|laboral|estatuto de los trabajadores|sentencia|tribunal supremo|tsj|audiencia nacional|doctrina',
  'i'
);

// Obliga a que las noticias de prensa tengan contexto jurídico-laboral real en España
const CONTEXTO_JURIDICO_LABORAL = /tribunal supremo|\btsj\b|audiencia nacional|juzgado de lo social|sentencia|fallo|doctrina|despido|laboral|trabajador|empresa|seguridad social|\binss\b|\btgss\b|mutua|convenio colectivo|estatuto de los trabajadores|inspecci[oó]n de trabajo/i;

// Bloquea oposiciones y noticias ajenas al ámbito laboral español (ej. altas hospitalarias de políticos/deportistas)
const EXCLUIR = /oposici[oó]n|concurso de traslado|libre designaci[oó]n|tribunal calificador|lista de admitidos|personal funcionario|cuerpo superior|escala t[eé]cnica|nombramiento|bolsa de empleo p[uú]blico|bolsonaro|telesur|prisi[oó]n domiciliaria|brasil|argentina|m[eé]xico|colombia|chile|per[uú]|venezuela|f[uú]tbol|la liga|champions|hospitalizado|ingresado en el hospital|alta hospitalaria/i;

function limpiarTextoXml(str) {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function esReciente(pubDateStr, maxHoras = ventanaHoras) {
  if (!pubDateStr) return false;
  const fechaPub = new Date(pubDateStr);
  if (isNaN(fechaPub.getTime())) return false;
  const diffHoras = (hoy.getTime() - fechaPub.getTime()) / (1000 * 60 * 60);
  return diffHoras >= -2 && diffHoras <= maxHoras;
}

function clasificarTema(texto) {
  for (const bloque of BLOQUES_TEMATICOS) {
    if (bloque.regex.test(texto)) {
      return { id: bloque.id, nombre: bloque.nombre };
    }
  }
  return { id: 'general', nombre: '📌 Normativa y Doctrina Laboral General' };
}

function extraerReferencia(texto, idPorDefecto = '') {
  if (idPorDefecto) return idPorDefecto;
  const patrones = [
    /\b(STSJ?\s+[A-ZÁÉÍÓÚÑa-z]+\s+\d+\/\d{4})/i,
    /\b(STS\s+\d+\/\d{4})/i,
    /\b(SAN\s+\d+\/\d{4})/i,
    /\b(STC\s+\d+\/\d{4})/i,
    /\b(Sentencia\s+(?:n[º°o.]?\s*)?\d+\/\d{4})/i,
    /\b(Rec\.\s*\d+\/\d{4})/i,
    /\b(ECLI:ES:[A-Z]+:\d{4}:\d+[A-Z]?)/i,
    /\b(BOE-[A-Z]-\d{4}-\d+)/i,
    /\b(RD(?:-ley)?\s+\d+\/\d{4})/i,
    /\b(BNR\s+\d+\/\d{4})/i
  ];
  for (const p of patrones) {
    const m = texto.match(p);
    if (m) return m[1].toUpperCase();
  }
  return '';
}

function agruparPorBloques(items) {
  const grupos = new Map();
  for (const item of items) {
    if (!grupos.has(item.tema)) {
      grupos.set(item.tema, []);
    }
    grupos.get(item.tema).push(item);
  }
  return grupos;
}

async function rastrearBOE() {
  const urlBoe = `https://www.boe.es/datosabiertos/api/boe/sumario/${fechaStr}`;
  const res = await fetch(urlBoe, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];

  const json = await res.json();
  const textoCrudo = JSON.stringify(json);
  const regexItems = /"identificador":"(BOE-A-\d+-\d+)"[^}]*?"titulo":"([^"]+)"/g;

  const hallazgos = [];
  let match;
  while ((match = regexItems.exec(textoCrudo)) !== null) {
    const [, id, titulo] = match;
    if (PALABRAS_CLAVE.test(titulo) && !EXCLUIR.test(titulo)) {
      const temaObj = clasificarTema(titulo);
      hallazgos.push({
        id,
        referencia: id,
        titulo,
        temaId: temaObj.id,
        tema: temaObj.nombre,
        fecha: fechaLegible,
        url: `https://www.boe.es/diario_boe/txt.php?id=${id}`
      });
    }
  }
  return hallazgos;
}

async function rastrearNoticiasRED() {
  const boletines = [];
  const vistos = new Set();

  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`("Boletín Noticias RED" OR "Noticias RED" OR "BNR") ("Seguridad Social" OR "SILTRA" OR "CASIA") ${filtroWhen}`)}&hl=es&gl=ES&ceid=ES:es`;
  const resRss = await fetch(rssUrl);
  if (resRss.ok) {
    const xml = await resRss.text();
    const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<\/item>/g;
    let m;
    while ((m = itemRegex.exec(xml)) !== null) {
      const titulo = limpiarTextoXml(m[1]);
      const link = limpiarTextoXml(m[2]);
      const pubDate = limpiarTextoXml(m[3]);
      const clave = titulo.slice(0, 45).toLowerCase();
      if (!vistos.has(clave) && esReciente(pubDate) && !EXCLUIR.test(titulo)) {
        vistos.add(clave);
        boletines.push({
          referencia: extraerReferencia(titulo) || 'Noticias RED',
          titulo,
          url: link,
          origen: 'TGSS / RED',
          fecha: new Date(pubDate).toLocaleDateString('es-ES')
        });
      }
    }
  }

  return boletines.slice(0, 4);
}

async function rastrearJurisprudenciaWebs() {
  const queries = [
    `(site:confilegal.com OR site:economistjurist.es OR site:elderecho.com OR site:iberley.es OR site:noticias.juridicas.com) ("Tribunal Supremo" OR "TSJ" OR "sentencia") (despido OR laboral OR "Seguridad Social" OR convenio) ${filtroWhen}`,
    `(site:cincodias.elpais.com OR site:expansion.com OR site:elconfidencial.com) ("Tribunal Supremo" OR "TSJ" OR "sentencia") (despido OR laboral OR trabajadores OR convenio) ${filtroWhen}`,
    `("Tribunal Supremo" OR "TSJ" OR "Juzgado de lo Social") ("incapacidad temporal" OR "545 días" OR "incapacidad permanente" OR "impugnación de alta" OR "ineptitud sobrevenida" OR "adaptación de puesto") ${filtroWhen}`,
    `("Tribunal Supremo" OR "TSJ" OR "Audiencia Nacional") ("despido nulo" OR "audiencia previa" OR "registro horario" OR "permiso retribuido" OR "jubilación parcial" OR "modificación sustancial") ${filtroWhen}`
  ];

  const sentencias = [];
  const vistos = new Set();

  for (const q of queries) {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=es&gl=ES&ceid=ES:es`;
    const res = await fetch(rssUrl);
    if (!res.ok) continue;

    const xml = await res.text();
    const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<\/item>/g;
    let m;
    while ((m = itemRegex.exec(xml)) !== null) {
      const titulo = limpiarTextoXml(m[1]);
      const link = limpiarTextoXml(m[2]);
      const pubDate = limpiarTextoXml(m[3]);
      const clave = titulo.slice(0, 50).toLowerCase();

      if (
        !vistos.has(clave) &&
        esReciente(pubDate) &&
        PALABRAS_CLAVE.test(titulo) &&
        CONTEXTO_JURIDICO_LABORAL.test(titulo) &&
        !EXCLUIR.test(titulo)
      ) {
        vistos.add(clave);
        const temaObj = clasificarTema(titulo);
        sentencias.push({
          referencia: extraerReferencia(titulo),
          titulo,
          temaId: temaObj.id,
          tema: temaObj.nombre,
          url: link,
          fecha: new Date(pubDate).toLocaleDateString('es-ES')
        });
      }
    }
  }

  const feedsBlogs = [
    { nombre: 'Blog Ignasi Beltrán', url: 'https://ignasibeltran.com/feed/' },
    { nombre: 'Blog Eduardo Rojo', url: 'http://www.eduardorojotorrecilla.es/feeds/posts/default?alt=rss' }
  ];

  for (const blog of feedsBlogs) {
    try {
      const res = await fetch(blog.url);
      if (!res.ok) continue;
      const xml = await res.text();
      const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<\/item>/g;
      let m;
      let count = 0;
      while ((m = itemRegex.exec(xml)) !== null && count < 4) {
        const titulo = limpiarTextoXml(m[1]);
        const link = limpiarTextoXml(m[2]);
        const pubDate = limpiarTextoXml(m[3]);
        if (esReciente(pubDate) && !vistos.has(titulo.slice(0, 50).toLowerCase())) {
          vistos.add(titulo.slice(0, 50).toLowerCase());
          const temaObj = clasificarTema(titulo);
          sentencias.push({
            referencia: extraerReferencia(titulo),
            titulo: `[${blog.nombre}] ${titulo}`,
            temaId: temaObj.id,
            tema: temaObj.nombre,
            url: link,
            fecha: new Date(pubDate).toLocaleDateString('es-ES')
          });
          count++;
        }
      }
    } catch (e) {
      console.log(`Aviso ${blog.nombre}:`, e.message);
    }
  }

  return sentencias.slice(0, 20);
}

function renderizarGruposHtml(grupos, esBoe = false) {
  let html = '';
  for (const [tema, items] of grupos.entries()) {
    html += `<h4 style="color: #1F201E; background: #EFECE6; padding: 6px 10px; border-radius: 6px; margin: 14px 0 8px 0;">${tema} (${items.length})</h4><ul>`;
    for (const item of items) {
      const badgeRef = item.referencia
        ? `<span style="background: #4A695E; color: #fff; font-size: 11px; padding: 2px 6px; border-radius: 4px; margin-right: 6px;">${item.referencia}</span>`
        : '';
      const linkCendoj = !esBoe && item.referencia
        ? ` · <a href="https://www.poderjudicial.es/search/indexAN.jsp" style="color: #C16C45;">Buscar ref. en CENDOJ</a>`
        : '';
      html += `<li style="margin-bottom: 8px;">${badgeRef}${item.titulo} <span style="color:#777; font-size: 12px;">(${item.fecha})</span> — <a href="${item.url}">${esBoe ? 'Ver en BOE' : 'Leer análisis'}</a>${linkCendoj}</li>`;
    }
    html += '</ul>';
  }
  return html;
}

async function ejecutar() {
  const [hallazgosBOE, boletinesRED, sentenciasCENDOJ] = await Promise.all([
    rastrearBOE(),
    rastrearNoticiasRED(),
    rastrearJurisprudenciaWebs()
  ]);

  let analisisIA = '';
  if (process.env.GEMINI_API_KEY && (hallazgosBOE.length || boletinesRED.length || sentenciasCENDOJ.length)) {
    const resumenEntrada = [
      hallazgosBOE.length ? 'NORMATIVA BOE:\n' + hallazgosBOE.map(h => `- [${h.tema}] [${h.referencia}] ${h.titulo}`).join('\n') : '',
      boletinesRED.length ? 'NOTICIAS RED / TGSS:\n' + boletinesRED.map(b => `- ${b.titulo}`).join('\n') : '',
      sentenciasCENDOJ.length ? 'JURISPRUDENCIA Y DOCTRINA LABORAL:\n' + sentenciasCENDOJ.map(s => `- [${s.tema}] ${s.referencia ? `[${s.referencia}] ` : ''}${s.titulo}`).join('\n') : ''
    ].filter(Boolean).join('\n\n');

    const prompt = `Eres un experto en Relaciones Laborales, Sistema RED (TGSS) y Compliance Socio-Laboral en España. Resume de forma ejecutiva para un departamento de RRLL las novedades del BOE, Boletines Noticias RED y sentencias sociales publicadas hoy (${fechaLegible}), organizando el resumen por bloques temáticos y citando siempre el número de sentencia o referencia oficial cuando aparezca:\n\n${resumenEntrada}`;

    const aiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    if (aiRes.ok) {
      const aiData = await aiRes.json();
      analisisIA = aiData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
  }

  const payloadWeb = {
    actualizado: new Date().toISOString(),
    fechaLegible,
    boe: hallazgosBOE,
    noticiasRed: boletinesRED,
    jurisprudencia: sentenciasCENDOJ,
    sintesisIA: analisisIA
  };
  fs.writeFileSync('radar_data.json', JSON.stringify(payloadWeb, null, 2), 'utf8');
  console.log(`radar_data.json guardado (ventana ${ventanaHoras}h) -> BOE: ${hallazgosBOE.length} | RED: ${boletinesRED.length} | Sentencias: ${sentenciasCENDOJ.length}`);

  if (hallazgosBOE.length === 0 && boletinesRED.length === 0 && sentenciasCENDOJ.length === 0) {
    console.log(`Hoy (${fechaLegible}) sin novedades nuevas en las últimas ${ventanaHoras}h.`);
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD
    }
  });

  const bloqueBOE = hallazgosBOE.length
    ? `<h3 style="color: #4A695E; margin-top: 20px;">📜 Normativa BOE por Temas (${hallazgosBOE.length})</h3>${renderizarGruposHtml(agruparPorBloques(hallazgosBOE), true)}`
    : '<p style="color: #666;">Sin disposiciones laborales nuevas en el BOE de hoy.</p>';

  const bloqueRED = boletinesRED.length ? `
    <h3 style="color: #2B5B84; margin-top: 24px;">🏛️ Boletines Noticias RED · TGSS / SILTRA / CASIA</h3>
    <ul>
      ${boletinesRED.map(b => `<li style="margin-bottom: 8px;"><strong>[${b.origen}]</strong> ${b.titulo} — <a href="${b.url}">Abrir Boletín / PDF</a></li>`).join('')}
    </ul>
  ` : '';

  const bloqueCENDOJ = sentenciasCENDOJ.length
    ? `<h3 style="color: #C16C45; margin-top: 24px;">⚖️ Jurisprudencia y Doctrina Social por Temas (${sentenciasCENDOJ.length})</h3>${renderizarGruposHtml(agruparPorBloques(sentenciasCENDOJ), false)}`
    : '<p style="color: #666;">Sin resoluciones sociales nuevas publicadas desde el último aviso.</p>';

  const cuerpoHtml = `
    <div style="font-family: sans-serif; color: #1F201E; max-width: 700px;">
      <h2 style="color: #4A695E; border-bottom: 2px solid #E6E3DB; padding-bottom: 8px;">LaborHub · Radar Diario BOE, Noticias RED y Jurisprudencia (${fechaLegible})</h2>
      ${bloqueBOE}
      ${bloqueRED}
      ${bloqueCENDOJ}
      ${analisisIA ? `<hr style="border: 1px solid #E6E3DB; margin: 24px 0;" /><h3 style="color: #1F201E;">🧠 Síntesis Ejecutiva RRLL</h3><div style="white-space: pre-line; background: #F6F5F2; padding: 15px; border-radius: 8px; border-left: 4px solid #4A695E;">${analisisIA}</div>` : ''}
      <p style="margin-top: 24px; font-size: 12px; color: #777;">
        Accesos directos: <a href="https://laborhub.es">Abrir LaborHub Web</a> · <a href="https://www.seg-social.es/wps/portal/wss/internet/InformacionUtil/5300/7855">Boletines Noticias RED</a> · <a href="https://www.poderjudicial.es/search/indexAN.jsp">Buscador CENDOJ</a>
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"LaborHub Radar" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject: `⚖️ LaborHub (${fechaLegible}): ${hallazgosBOE.length} BOE · ${sentenciasCENDOJ.length} Sentencias nuevas`,
    html: cuerpoHtml
  });
}

ejecutar();
