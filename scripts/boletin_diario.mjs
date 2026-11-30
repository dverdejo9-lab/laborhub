import nodemailer from 'nodemailer';

const hoy = new Date();
const yyyy = hoy.getFullYear();
const mm = String(hoy.getMonth() + 1).padStart(2, '0');
const dd = String(hoy.getDate()).padStart(2, '0');
const fechaStr = `${yyyy}${mm}${dd}`;
const fechaLegible = `${dd}/${mm}/${yyyy}`;

const PALABRAS_CLAVE = /trabajo|laboral|seguridad social|convenio colectivo|estatuto de los trabajadores|cotizaci[oó]n|salario m[ií]nimo|despido|er[te]|igualdad|prevenci[oó]n de riesgos|inspecci[oó]n de trabajo|c[aá]rnicas|alimentaci[oó]n|subrogaci[oó]n|teletrabajo|registro horario|incapacidad temporal/i;
const EXCLUIR = /oposici[oó]n|concurso de traslado|libre designaci[oó]n|tribunal calificador|lista de admitidos|personal funcionario|cuerpo superior|escala t[eé]cnica|nombramiento/i;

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
    'site:poderjudicial.es/search/ "Sala de lo Social" OR "Tribunal Supremo" despido OR convenio OR laboral when:7d',
    '("Tribunal Supremo" OR "TSJ") ("Sala de lo Social" OR "sentencia") (despido OR "convenio colectivo" OR "seguridad social" OR "registro horario") when:2d'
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
      const clave = titulo.slice(0, 50).toLowerCase();
      if (!vistos.has(clave) && PALABRAS_CLAVE.test(titulo)) {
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
  return sentencias.slice(0, 10);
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

    const prompt = `Eres un experto en Relaciones Laborales en España. Resume de forma ejecutiva para un departamento de RRLL las novedades del BOE y las sentencias sociales recientes (${fechaLegible}), destacando el criterio doctrinal y el impacto práctico en empresa:\n\n${resumenEntrada}`;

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
