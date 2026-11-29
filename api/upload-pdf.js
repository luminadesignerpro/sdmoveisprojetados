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
    const safeName = (fileName || `Orcamento-${numOs || '0001'}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');

    let catboxFile = '';
    let ntfyFileId = '';

    // 1. Upload permanente para Catbox.moe
    try {
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('fileToUpload', new Blob([pdfBuffer], { type: 'application/pdf' }), safeName);

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const rCat = await fetch('https://catbox.moe/user/api.php', {
        method: 'POST',
        body: form,
        signal: ctrl.signal
      });
      clearTimeout(timer);

      if (rCat.ok) {
        const txt = (await rCat.text()).trim();
        if (txt.startsWith('https://files.catbox.moe/')) {
          catboxFile = txt.replace('https://files.catbox.moe/', '').trim();
        }
      }
    } catch (eCat) {
      console.warn('Catbox upload warning:', eCat.message);
    }

    // 2. Fallback/espelho para ntfy.sh se Catbox falhar
    if (!catboxFile && numOs) {
      try {
        const numLimpo = String(numOs).replace(/\D/g, '') || '0001';
        const ctrlN = new AbortController();
        const timerN = setTimeout(() => ctrlN.abort(), 6000);
        const rNtfy = await fetch(`https://ntfy.sh/sdm_os_${numLimpo}_pdf`, {
          method: 'POST',
          body: pdfBuffer,
          headers: { 'Filename': safeName },
          signal: ctrlN.signal
        });
        clearTimeout(timerN);
        if (rNtfy.ok) {
          const dN = await rNtfy.json().catch(() => ({}));
          if (dN.attachment && dN.attachment.url) {
            const parts = dN.attachment.url.split('/');
            ntfyFileId = dN.id || parts[parts.length - 1].split('.')[0];
          } else if (dN.id) {
            ntfyFileId = dN.id;
          }
        }
      } catch (eNtfy) {
        console.warn('Ntfy fallback warning:', eNtfy.message);
      }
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

