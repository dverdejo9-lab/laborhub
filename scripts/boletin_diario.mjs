import nodemailer from 'nodemailer';

const hoy = new Date();
const yyyy = hoy.getFullYear();
const mm = String(hoy.getMonth() + 1).padStart(2, '0');
const dd = String(hoy.getDate()).padStart(2, '0');
const fechaStr = `${yyyy}${mm}${dd}`;
const fechaLegible = `${dd}/${mm}/${yyyy}`;

const PALABRAS_CLAVE = new RegExp([
  // General laboral y contratación
  'trabajo', 'laboral', 'estatuto de los trabajadores', 'convenio colectivo',
  'contrato formativo', 'formaci[oó]n en alternancia', 'fijo[- ]discontinuo',
  'subrogaci[oó]n', 'sucesi[oó]n de empresa', 'cesi[oó]n ilegal', 'contrata',
  'precontractual', 'rd 723\\/2026', 'per[ií]odo de prueba',
  // IT, 545 días, IP y Seguridad Social
  'seguridad social', 'incapacidad temporal', 'baja m[eé]dica', 'alta m[eé]dica',
  '545 d[ií]as', '365 d[ií]as', 'demora de calificaci[oó]n', 'pr[oó]rroga de it',
  'incapacidad permanente', 'gran invalidez', 'tribunal m[eé]dico', '\\bevi\\b', '\\binss\\b',
  'mutua', 'accidente de trabajo', 'enfermedad profesional', 'contingencia',
  'impugnaci[oó]n de alta', 'reca[ií]da', 'reserva de puesto', '48\\.2',
  // Adaptación de puesto, despido y modificaciones
  'adaptaci[oó]n de puesto', 'ajuste[s]? razonable[s]?', 'reubicaci[oó]n',
  'ineptitud sobrevenida', '49\\.1\\.e', 'despido', 'nulidad', 'audiencia previa',
  'modificaci[oó]n sustancial', 'art[íi]culo 41', 'art\\. 41', 'movilidad geogr[aá]fica',
  'expediente disciplinario', 'sanci[oó]n laboral', 'finiquito', 'indemnizaci[oó]n',
  // Tiempo de trabajo, permisos y salario
  'registro horario', 'control horario', 'jornada', 'horas extra', 'exceso de jornada',
  'distribuci[oó]n irregular', 'vacaciones', 'permiso retribuido', 'lactancia',
  'nacimiento y cuidado', 'conciliaci[oó]n', '34\\.8', 'teletrabajo',
  'salario m[ií]nimo', 'cotizaci[oó]n', 'base reguladora', 'brecha salarial',
  // Jubilación y relevo
  'jubilaci[oó]n parcial', 'contrato de relevo', 'jubilaci[oó]n ordinaria', 'pens[ií]on',
  // Compliance, vigilancia y prevención
  'igualdad', 'prevenci[oó]n de riesgos', 'inspecci[oó]n de trabajo', 'desconexi[oó]n digital',
  'videovigilancia', 'geolocalizaci[oó]n', 'acoso', 'canal de denuncias', 'une 19604',
  // Sectores específicos
  'c[aá]rnicas', 'alimentaci[oó]n', 'alimentos compuestos', 'supermercados', 'cooperativas de cr[eé]dito', 'gercat'
].join('|'), 'i');

const EXCLUIR = /oposici[oó]n|concurso de traslado|libre designaci[oó]n|tribunal calificador|lista de admitidos|personal funcionario|cuerpo superior|escala t[eé]cnica|nombramiento|bolsa de empleo p[uú]blico/i;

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

async function rastrearCENDOJ() {
  const queries = [
    // 1. Indexación directa en CENDOJ / Poder Judicial
    'site:poderjudicial.es/search/ "Sala de lo Social" (despido OR "incapacidad temporal" OR "incapacidad permanente" OR convenio) when:7d',
    // 2. Incapacidad temporal, 545 días, alta médica e incapacidad permanente
    '("Tribunal Supremo" OR "TSJ" OR "Sala de lo Social") ("incapacidad temporal" OR "545 días" OR "incapacidad permanente" OR "alta médica" OR "ineptitud sobrevenida") when:3d',
    // 3. Adaptación de puesto, despido, audiencia previa y modificaciones
    '("Tribunal Supremo" OR "TSJ" OR "Sala de lo Social") ("adaptación de puesto" OR "ajustes razonables" OR "despido nulo" OR "audiencia previa" OR "modificación sustancial") when:3d',
    // 4. Registro horario, permisos, jubilación parcial y convenios
    '("Tribunal Supremo" OR "TSJ" OR "Sala de lo Social") ("registro horario" OR "permiso retribuido" OR "lactancia" OR "jubilación parcial" OR "convenio colectivo") when:3d'
  ];

  const sentencias = [];
  const vistos = new Set();

  for (const q of queries) {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=es&gl=ES&ceid=ES:es`;
    const res = await fetch(rssUrl);
    if (!res.ok) continue;

    const xml = await res.text();
    const itemRegex = /<item>[\s\S]*?<title><!\[CDATA\[(.*?)\]\]><\/title>[\s\S]*?<link>(.*?)<\/link>[\s\S]*?<pubDate>(.*?)<\/pubDate>[\s\S]*?<\/item>/g;
    let m;
    while ((m = itemRegex.exec(xml)) !== null) {
      const [, titulo, link, pubDate] = m;
      const clave = titulo.slice(0, 55).toLowerCase();
      if (!vistos.has(clave) && PALABRAS_CLAVE.test(titulo) && !EXCLUIR.test(titulo)) {
        vistos.add(clave);
        sentencias.push({
          titulo,
          url: link,
          fecha: new Date(pubDate).toLocaleDateString('es-ES'),
          esCendojDirecto: link.includes('poderjudicial.es')
        });
      }
    }
  }
  return sentencias.slice(0, 15);
}

async function ejecutar() {
  const [hallazgosBOE, sentenciasCENDOJ] = await Promise.all([
    rastrearBOE(),
    rastrearCENDOJ()
  ]);

  if (hallazgosBOE.length === 0 && sentenciasCENDOJ.length === 0) {
    console.log(`Hoy (${fechaLegible}) sin novedades relevantes en BOE ni jurisprudencia laboral.`);
    return;
  }

  let analisisIA = '';
  if (process.env.GEMINI_API_KEY) {
    const resumenEntrada = [
      hallazgosBOE.length ? 'NORMATIVA BOE:\n' + hallazgosBOE.map(h => `- [${h.id}] ${h.titulo}`).join('\n') : '',
      sentenciasCENDOJ.length ? 'JURISPRUDENCIA SOCIAL / CENDOJ:\n' + sentenciasCENDOJ.map(s => `- ${s.titulo}`).join('\n') : ''
    ].filter(Boolean).join('\n\n');

    const prompt = `Eres un experto en Relaciones Laborales y Compliance Socio-Laboral en España. Resume de forma ejecutiva para un departamento de RRLL las novedades del BOE y las sentencias sociales recientes (${fechaLegible}), destacando el criterio doctrinal (especialmente en materia de IT, 545 días, incapacidad permanente, adaptación de puesto, despido y tiempo de trabajo) y su impacto práctico en empresa:\n\n${resumenEntrada}`;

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

  const bloqueCENDOJ = sentenciasCENDOJ.length ? `
    <h3 style="color: #C16C45; margin-top: 24px;">⚖️ Jurisprudencia Social · TS / TSJ / CENDOJ (${sentenciasCENDOJ.length})</h3>
    <ul>
      ${sentenciasCENDOJ.map(s => `<li style="margin-bottom: 8px;">${s.esCendojDirecto ? '<strong>[CENDOJ]</strong> ' : ''}${s.titulo} <span style="color:#777; font-size: 12px;">(${s.fecha})</span> — <a href="${s.url}">Leer resolución / análisis</a></li>`).join('')}
    </ul>
  ` : '<p style="color: #666;">Sin resoluciones sociales nuevas detectadas hoy.</p>';

  const cuerpoHtml = `
    <div style="font-family: sans-serif; color: #1F201E; max-width: 680px;">
      <h2 style="color: #4A695E; border-bottom: 2px solid #E6E3DB; padding-bottom: 8px;">LaborHub · Radar Normativo y Jurisprudencial (${fechaLegible})</h2>
      ${bloqueBOE}
      ${bloqueCENDOJ}
      ${analisisIA ? `<hr style="border: 1px solid #E6E3DB; margin: 24px 0;" /><h3 style="color: #1F201E;">🧠 Síntesis Ejecutiva RRLL</h3><div style="white-space: pre-line; background: #F6F5F2; padding: 15px; border-radius: 8px; border-left: 4px solid #4A695E;">${analisisIA}</div>` : ''}
      <p style="margin-top: 24px; font-size: 12px; color: #777;">Buscador directo CENDOJ: <a href="https://www.poderjudicial.es/search/indexAN.jsp">Abrir fondo documental CENDOJ</a></p>
    </div>
  `;

  await transporter.sendMail({
    from: `"LaborHub Radar" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject: `⚖️ LaborHub (${fechaLegible}): ${hallazgosBOE.length} BOE · ${sentenciasCENDOJ.length} Sentencias`,
    html: cuerpoHtml
  });

  console.log(`Correo enviado: ${hallazgosBOE.length} BOE y ${sentenciasCENDOJ.length} sentencias.`);
}

ejecutar();
