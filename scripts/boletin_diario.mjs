import nodemailer from 'nodemailer';

const hoy = new Date();
const yyyy = hoy.getFullYear();
const mm = String(hoy.getMonth() + 1).padStart(2, '0');
const dd = String(hoy.getDate()).padStart(2, '0');
const fechaStr = `${yyyy}${mm}${dd}`;
const fechaLegible = `${dd}/${mm}/${yyyy}`;

const PALABRAS_CLAVE = new RegExp([
  'trabajo', 'laboral', 'estatuto de los trabajadores', 'convenio colectivo',
  'contrato formativo', 'formaci[oó]n en alternancia', 'fijo[- ]discontinuo',
  'subrogaci[oó]n', 'sucesi[oó]n de empresa', 'cesi[oó]n ilegal', 'contrata',
  'seguridad social', 'incapacidad temporal', 'baja m[eé]dica', 'alta m[eé]dica',
  '545 d[ií]as', '365 d[ií]as', 'demora de calificaci[oó]n', 'pr[oó]rroga',
  'incapacidad permanente', 'gran invalidez', 'tribunal m[eé]dico', '\\bevi\\b', '\\binss\\b', '\\btgss\\b',
  'mutua', 'accidente de trabajo', 'enfermedad profesional', 'contingencia',
  'impugnaci[oó]n de alta', 'reca[ií]da', 'reserva de puesto', '48\\.2',
  'noticias red', 'bolet[ií]n red', '\\bbnr\\b', 'siltra', 'casia', 'afiliaci[oó]n',
  'adaptaci[oó]n de puesto', 'ajuste[s]? razonable[s]?', 'reubicaci[oó]n',
  'ineptitud sobrevenida', '49\\.1\\.e', 'despido', 'nulidad', 'audiencia previa',
  'modificaci[oó]n sustancial', 'art[íi]culo 41', 'art\\. 41', 'movilidad geogr[aá]fica',
  'expediente disciplinario', 'sanci[oó]n laboral', 'finiquito', 'indemnizaci[oó]n',
  'registro horario', 'control horario', 'jornada', 'horas extra', 'exceso de jornada',
  'distribuci[oó]n irregular', 'vacaciones', 'permiso retribuido', 'lactancia',
  'nacimiento y cuidado', 'conciliaci[oó]n', '34\\.8', 'teletrabajo',
  'salario m[ií]nimo', 'cotizaci[oó]n', 'base reguladora', 'brecha salarial',
  'jubilaci[oó]n parcial', 'contrato de relevo', 'jubilaci[oó]n ordinaria', 'pens[ií]on',
  'igualdad', 'prevenci[oó]n de riesgos', 'inspecci[oó]n de trabajo', 'desconexi[oó]n digital',
  'videovigilancia', 'geolocalizaci[oó]n', 'acoso', 'canal de denuncias', 'une 19604',
  'c[aá]rnicas', 'alimentaci[oó]n', 'alimentos compuestos', 'supermercados', 'cooperativas de cr[eé]dito', 'gercat',
  'sentencia', 'tribunal supremo', 'tsj', 'audiencia nacional', 'doctrina'
].join('|'), 'i');

const EXCLUIR = /oposici[oó]n|concurso de traslado|libre designaci[oó]n|tribunal calificador|lista de admitidos|personal funcionario|cuerpo superior|escala t[eé]cnica|nombramiento|bolsa de empleo p[uú]blico/i;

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
      hallazgos.push({ id, titulo, url: `https://www.boe.es/diario_boe/txt.php?id=${id}` });
    }
  }
  return hallazgos;
}

async function rastrearNoticiasRED() {
  const boletines = [];
  const vistos = new Set();

  try {
    const urlTgss = `https://www.seg-social.es/wps/portal/wss/internet/InformacionUtil/5300/7855/5304/${yyyy}`;
    const res = await fetch(urlTgss, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LaborHubRadar/1.0)' }
    });
    if (res.ok) {
      const html = await res.text();
      const pdfRegex = /<a[^>]+href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = pdfRegex.exec(html)) !== null) {
        const href = m[1].startsWith('http') ? m[1] : `https://www.seg-social.es${m[1]}`;
        const texto = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (/bolet[ií]n|bnr|noticias red/i.test(texto) && !vistos.has(href)) {
          vistos.add(href);
          boletines.push({ titulo: texto, url: href, origen: 'TGSS Directo' });
        }
      }
    }
  } catch (e) {
    console.log('Aviso TGSS directo:', e.message);
  }

  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent('("Boletín Noticias RED" OR "Noticias RED" OR "BNR") ("Seguridad Social" OR "SILTRA" OR "CASIA") when:7d')}&hl=es&gl=ES&ceid=ES:es`;
  const resRss = await fetch(rssUrl);
  if (resRss.ok) {
    const xml = await resRss.text();
    const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/g;
    let m;
    while ((m = itemRegex.exec(xml)) !== null) {
      const titulo = limpiarTextoXml(m[1]);
      const link = limpiarTextoXml(m[2]);
      const clave = titulo.slice(0, 45).toLowerCase();
      if (!vistos.has(clave)) {
        vistos.add(clave);
        boletines.push({ titulo, url: link, origen: 'Alerta RED' });
      }
    }
  }

  return boletines.slice(0, 4);
}

async function rastrearJurisprudenciaWebs() {
  const queries = [
    '(site:confilegal.com OR site:economistjurist.es OR site:elderecho.com OR site:iberley.es OR site:noticias.juridicas.com) ("Tribunal Supremo" OR "TSJ" OR "sentencia") (despido OR laboral OR "Seguridad Social" OR convenio) when:7d',
    '(site:cincodias.elpais.com OR site:expansion.com OR site:elconfidencial.com) ("Tribunal Supremo" OR "TSJ" OR "sentencia") (despido OR laboral OR trabajadores OR convenio) when:7d',
    '("Tribunal Supremo" OR "TSJ" OR "sentencia") ("incapacidad temporal" OR "545 días" OR "incapacidad permanente" OR "alta médica" OR "ineptitud sobrevenida" OR "adaptación de puesto") when:7d',
    '("Tribunal Supremo" OR "TSJ" OR "sentencia") ("despido nulo" OR "audiencia previa" OR "registro horario" OR "permiso retribuido" OR "jubilación parcial" OR "modificación sustancial") when:7d'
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
      if (!vistos.has(clave) && PALABRAS_CLAVE.test(titulo) && !EXCLUIR.test(titulo)) {
        vistos.add(clave);
        sentencias.push({
          titulo,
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
      while ((m = itemRegex.exec(xml)) !== null && count < 3) {
        const titulo = limpiarTextoXml(m[1]);
        const link = limpiarTextoXml(m[2]);
        const pubDate = limpiarTextoXml(m[3]);
        const fechaItem = new Date(pubDate);
        const haceDias = (hoy - fechaItem) / (1000 * 60 * 60 * 24);
        if (haceDias <= 7 && !vistos.has(titulo.slice(0, 50).toLowerCase())) {
          vistos.add(titulo.slice(0, 50).toLowerCase());
          sentencias.push({
            titulo: `[${blog.nombre}] ${titulo}`,
            url: link,
            fecha: fechaItem.toLocaleDateString('es-ES')
          });
          count++;
        }
      }
    } catch (e) {
      console.log(`Aviso ${blog.nombre}:`, e.message);
    }
  }

  return sentencias.slice(0, 15);
}

async function ejecutar() {
  const [hallazgosBOE, boletinesRED, sentenciasCENDOJ] = await Promise.all([
    rastrearBOE(),
    rastrearNoticiasRED(),
    rastrearJurisprudenciaWebs()
  ]);

  console.log(`Detectados -> BOE: ${hallazgosBOE.length} | RED: ${boletinesRED.length} | Sentencias/Doctrina: ${sentenciasCENDOJ.length}`);

  if (hallazgosBOE.length === 0 && boletinesRED.length === 0 && sentenciasCENDOJ.length === 0) {
    console.log(`Hoy (${fechaLegible}) sin novedades relevantes.`);
    return;
  }

  let analisisIA = '';
  if (process.env.GEMINI_API_KEY) {
    const resumenEntrada = [
      hallazgosBOE.length ? 'NORMATIVA BOE:\n' + hallazgosBOE.map(h => `- [${h.id}] ${h.titulo}`).join('\n') : '',
      boletinesRED.length ? 'NOTICIAS RED / TGSS:\n' + boletinesRED.map(b => `- ${b.titulo}`).join('\n') : '',
      sentenciasCENDOJ.length ? 'JURISPRUDENCIA Y DOCTRINA LABORAL:\n' + sentenciasCENDOJ.map(s => `- ${s.titulo}`).join('\n') : ''
    ].filter(Boolean).join('\n\n');

    const prompt = `Eres un experto en Relaciones Laborales, Sistema RED (TGSS) y Compliance Socio-Laboral en España. Resume de forma ejecutiva para un departamento de RRLL las novedades del BOE, Boletines Noticias RED y sentencias sociales recientes (${fechaLegible}), destacando el impacto operativo y los criterios doctrinales:\n\n${resumenEntrada}`;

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

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD
    }
  });

  const bloqueBOE = hallazgosBOE.length ? `
    <h3 style="color: #4A695E; margin-top: 20px;">📜 Normativa BOE (${hallazgosBOE.length})</h3>
    <ul>
      ${hallazgosBOE.map(h => `<li style="margin-bottom: 8px;"><strong>${h.id}:</strong> ${h.titulo} — <a href="${h.url}">Ver en BOE</a></li>`).join('')}
    </ul>
  ` : '<p style="color: #666;">Sin disposiciones laborales nuevas en el BOE de hoy.</p>';

  const bloqueRED = boletinesRED.length ? `
    <h3 style="color: #2B5B84; margin-top: 24px;">🏛️ Boletines Noticias RED · TGSS / SILTRA / CASIA</h3>
    <ul>
      ${boletinesRED.map(b => `<li style="margin-bottom: 8px;"><strong>[${b.origen}]</strong> ${b.titulo} — <a href="${b.url}">Abrir Boletín / PDF</a></li>`).join('')}
    </ul>
  ` : '';

  const bloqueCENDOJ = sentenciasCENDOJ.length ? `
    <h3 style="color: #C16C45; margin-top: 24px;">⚖️ Jurisprudencia y Doctrina Social · Webs Jurídicas y Blogs (${sentenciasCENDOJ.length})</h3>
    <ul>
      ${sentenciasCENDOJ.map(s => `<li style="margin-bottom: 8px;">${s.titulo} <span style="color:#777; font-size: 12px;">(${s.fecha})</span> — <a href="${s.url}">Leer sentencia / análisis</a></li>`).join('')}
    </ul>
  ` : '<p style="color: #666;">Sin resoluciones sociales nuevas detectadas hoy.</p>';

  const cuerpoHtml = `
    <div style="font-family: sans-serif; color: #1F201E; max-width: 680px;">
      <h2 style="color: #4A695E; border-bottom: 2px solid #E6E3DB; padding-bottom: 8px;">LaborHub · Radar BOE, Noticias RED y Jurisprudencia (${fechaLegible})</h2>
      ${bloqueBOE}
      ${bloqueRED}
      ${bloqueCENDOJ}
      ${analisisIA ? `<hr style="border: 1px solid #E6E3DB; margin: 24px 0;" /><h3 style="color: #1F201E;">🧠 Síntesis Ejecutiva RRLL</h3><div style="white-space: pre-line; background: #F6F5F2; padding: 15px; border-radius: 8px; border-left: 4px solid #4A695E;">${analisisIA}</div>` : ''}
      <p style="margin-top: 24px; font-size: 12px; color: #777;">
        Accesos directos: <a href="https://www.seg-social.es/wps/portal/wss/internet/InformacionUtil/5300/7855">Boletines Noticias RED</a> · <a href="https://www.poderjudicial.es/search/indexAN.jsp">Buscador CENDOJ</a>
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"LaborHub Radar" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject: `⚖️ LaborHub (${fechaLegible}): ${hallazgosBOE.length} BOE · ${sentenciasCENDOJ.length} Sentencias · Noticias RED`,
    html: cuerpoHtml
  });

  console.log(`Correo enviado: ${hallazgosBOE.length} BOE, ${boletinesRED.length} RED y ${sentenciasCENDOJ.length} sentencias.`);
}

ejecutar();
