const https = require('https');

function uploadToCatbox(pdfBuffer, fileName) {
  return new Promise((resolve, reject) => {
    const boundary = '----FormBoundary' + Math.random().toString(36).slice(2);

    // Monta multipart/form-data manualmente (sem FormData/Blob)
    const part1 = Buffer.from(
      '--' + boundary + '\r\n' +
      'Content-Disposition: form-data; name="reqtype"\r\n\r\n' +
      'fileupload\r\n' +
      '--' + boundary + '\r\n' +
      'Content-Disposition: form-data; name="fileToUpload"; filename="' + fileName + '"\r\n' +
      'Content-Type: application/pdf\r\n\r\n'
    );
    const part2 = Buffer.from('\r\n--' + boundary + '--\r\n');
    const body = Buffer.concat([part1, pdfBuffer, part2]);

    const options = {
      hostname: 'catbox.moe',
      path: '/user/api.php',
      method: 'POST',
      headers: {
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': body.length,
        'User-Agent': 'SDMoveis/1.0'
      },
      timeout: 10000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        const txt = data.trim();
        if (txt.startsWith('https://files.catbox.moe/')) {
          resolve(txt.replace('https://files.catbox.moe/', '').trim());
        } else {
          resolve('');
        }
      });
    });

    req.on('error', (e) => resolve(''));
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.write(body);
    req.end();
  });
}

function uploadToNtfy(pdfBuffer, fileName, numOs) {
  return new Promise((resolve) => {
    const numLimpo = String(numOs || '0001').replace(/\D/g, '') || '0001';
    const options = {
      hostname: 'ntfy.sh',
      path: '/sdm_os_' + numLimpo + '_pdf',
      method: 'POST',
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': pdfBuffer.length,
        'Filename': fileName
      },
      timeout: 8000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const dN = JSON.parse(data);
          if (dN.attachment && dN.attachment.url) {
            const parts = dN.attachment.url.split('/');
            resolve(dN.id || parts[parts.length - 1].split('.')[0]);
          } else if (dN.id) {
            resolve(dN.id);
          } else {
            resolve('');
          }
        } catch (_) { resolve(''); }
      });
    });

    req.on('error', () => resolve(''));
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.write(pdfBuffer);
    req.end();
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const { pdfBase64, fileName, numOs } = req.body || {};
    if (!pdfBase64 || typeof pdfBase64 !== 'string') {
      return res.status(400).json({ error: 'PDF base64 obrigatório.' });
    }

    const cleanB64 = pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64;
    const pdfBuffer = Buffer.from(cleanB64, 'base64');
    const safeName = (fileName || ('Orcamento-' + (numOs || '0001') + '.pdf')).replace(/[^a-zA-Z0-9._-]/g, '_');

    // 1. Tenta Catbox.moe
    const catboxFile = await uploadToCatbox(pdfBuffer, safeName);

    // 2. Fallback ntfy se Catbox falhar
    let ntfyFileId = '';
    if (!catboxFile && numOs) {
      ntfyFileId = await uploadToNtfy(pdfBuffer, safeName, numOs);
    }

    if (!catboxFile && !ntfyFileId) {
      return res.status(502).json({ error: 'Não foi possível armazenar o PDF na nuvem.' });
    }

    return res.status(200).json({ c: catboxFile, p: ntfyFileId });
  } catch (err) {
    console.error('Erro em upload-pdf:', err);
    return res.status(500).json({ error: err.message || 'Erro interno ao salvar PDF.' });
  }
};
