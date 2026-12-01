const loadingTimeout = setTimeout(() => window.fieldnoteLoadError(), 45000);
window.fieldnoteLoadError = () => {
  const loading = document.getElementById('loading');
  if (!loading) return;
  document.getElementById('loading-status').textContent = '暂时无法载入，请刷新页面重试。';
  loading.querySelector('progress')?.remove();
};
window.addEventListener('flutter-first-frame', () => {
  clearTimeout(loadingTimeout);
  document.getElementById('loading')?.remove();
}, { once: true });

let cancelJob;
window.subscriptionPanel = {
  convert(input, onProgress) {
    return new Promise(resolve => {
      let worker;
      try {
        worker = new Worker(new URL('converter-worker.js', document.baseURI));
      } catch {
        resolve({ error: 'CONVERSION_FAILED' });
        return;
      }
      const timeout = setTimeout(() => finish({ error: 'TIMEOUT' }), 45000);
      function finish(result) {
        clearTimeout(timeout);
        worker.terminate();
        cancelJob = undefined;
        resolve(result);
      }
      cancelJob = () => finish({ error: 'CANCELLED' });
      worker.onmessage = ({ data }) => {
        if (data.progress) onProgress(data.progress);
        else finish(data);
      };
      worker.onerror = () => finish({ error: 'CONVERSION_FAILED' });
      worker.postMessage(JSON.parse(input));
    });
  },
  cancel() { cancelJob?.(); },
  chooseFile() {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.style.display = 'none';
      const finish = result => { input.remove(); resolve(result); };
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return finish({});
        if (file.size > 16 * 1024 * 1024) return finish({ error: 'BODY_TOO_LARGE' });
        try { finish({ text: await file.text(), name: file.name }); }
        catch { finish({ error: 'INVALID_SUBSCRIPTION' }); }
      }, { once: true });
      input.addEventListener('cancel', () => finish({}), { once: true });
      document.body.append(input);
      input.click();
    });
  },
  download(name, text) {
    const blob = new Blob([text], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    // Safari needs the object URL to stay alive until it starts the download.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
};
