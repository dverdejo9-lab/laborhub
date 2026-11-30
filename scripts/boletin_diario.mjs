import nodemailer from 'nodemailer';

const hoy = new Date();
const yyyy = hoy.getFullYear();
const mm = String(hoy.getMonth() + 1).padStart(2, '0');
const dd = String(hoy.getDate()).padStart(2, '0');
const fechaStr = `${yyyy}${mm}${dd}`;
const fechaLegible = `${dd}/${mm}/${yyyy}`;

const PALABRAS_CLAVE = /trabajo|laboral|seguridad social|convenio colectivo|estatuto de los trabajadores|cotizaci[oó]n|salario m[ií]nimo|despido|er[te]|igualdad|prevenci[oó]n de riesgos|inspecci[oó]n de trabajo|c[aá]rnicas|alimentaci[oó]n/i;
const EXCLUIR = /oposici[oó]n|concurso de traslado|libre designaci[oó]n|tribunal calificador|lista de admitidos|personal funcionario|cuerpo superior|escala t[eé]cnica|nombramiento/i;

async function ejecutar() {
  const urlBoe = `https://www.boe.es/datosabiertos/api/boe/sumario/${fechaStr}`;
  const res = await fetch(urlBoe, { headers: { Accept: 'application/json' } });

  if (!res.ok) {
    console.log(`Sin sumario BOE disponible hoy (${fechaLegible}) - Estado ${res.status}`);
    return;
  }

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

  if (hallazgos.length === 0) {
    console.log(`Hoy (${fechaLegible}) no hay disposiciones laborales relevantes para empresa.`);
    return;
  }

  const listaTexto = hallazgos.map(h => `- [${h.id}] ${h.titulo} (${h.url})`).join('\n');

  let analisisIA = '';
  if (process.env.GEMINI_API_KEY) {
    const prompt = `Eres un experto en Relaciones Laborales en España. Resume de forma ejecutiva para un departamento de RRLL las siguientes disposiciones publicadas hoy (${fechaLegible}) en el BOE, indicando impacto práctico en empresa:\n\n${listaTexto}`;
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

  const cuerpoHtml = `
    <div style="font-family: sans-serif; color: #1F201E; max-width: 650px;">
      <h2 style="color: #4A695E;">LaborHub · Radar Normativo BOE (${fechaLegible})</h2>
      <p>Se han detectado <strong>${hallazgos.length}</strong> disposiciones con impacto laboral:</p>
      <ul>
        ${hallazgos.map(h => `<li style="margin-bottom: 8px;"><strong>${h.id}:</strong> ${h.titulo} — <a href="${h.url}">Ver en BOE</a></li>`).join('')}
      </ul>
      ${analisisIA ? `<hr style="border: 1px solid #E6E3DB; margin: 20px 0;" /><h3>Análisis Ejecutivo IA</h3><div style="white-space: pre-line; background: #F6F5F2; padding: 15px; border-radius: 8px;">${analisisIA}</div>` : ''}
    </div>
  `;

  await transporter.sendMail({
    from: `"LaborHub Radar" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject: `⚖️ LaborHub BOE (${fechaLegible}): ${hallazgos.length} novedades laborales`,
    html: cuerpoHtml
  });

  console.log(`Correo enviado con ${hallazgos.length} novedades.`);
}

ejecutar();
