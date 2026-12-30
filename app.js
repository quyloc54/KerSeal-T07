/**
 * Mô-đun điều phối giao diện người dùng & sự kiện kéo thả (T07 - KerSeal Web)
 */
(() => {
  const appState = {
    queue: [],
    createdZipBlob: null,
    createdZipName: 't07_kerseal_goi_du_lieu.zip',
    createdZipSha: '',
    inspected: null,
    recoveredZipBlob: null,
    recoveredZipName: 'recovered_archive.zip',
    lockTargetFile: null,
    unlockTargetFile: null
  };

  // ===========================================================================
  // HUY HIỆU T07 DỰ PHÒNG SẮC NÉT KHI KHÔNG TẢI ĐƯỢC ẢNH LOGO
  // ===========================================================================
  function setupLogoFallback() {
    const img = document.getElementById('academyLogoImg');
    const canvas = document.getElementById('t07EmblemCanvas');

    function drawCrispT07Emblem() {
      img.classList.add('hidden');
      canvas.classList.remove('hidden');
      const ctx = canvas.getContext('2d');
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.beginPath();
      ctx.arc(cx, cy, 52, 0, Math.PI * 2);
      ctx.fillStyle = '#b91c1c';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#facc15';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, Math.PI * 2);
      ctx.fillStyle = '#102a4c';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fde047';
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 26px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', cx, cy - 8);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 17px "JetBrains Mono", monospace';
      ctx.fillText('T07', cx, cy + 18);
    }

    img.addEventListener('error', drawCrispT07Emblem);
    if (img.complete && img.naturalWidth === 0) {
      drawCrispT07Emblem();
    }
  }

  // ===========================================================================
  // TIỆN ÍCH GIAO DIỆN: ĐỊNH DẠNG, TẢI TỆP & THÔNG BÁO
  // ===========================================================================
  function formatSize(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, idx);
    return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, level = 'info') {
    const bar = document.getElementById('toastBar');
    const inner = document.getElementById('toastInner');
    const label = document.getElementById('toastMsg');
    const cls = {
      info: 'bg-blue-50 border-blue-300 text-navydeep',
      ok: 'bg-emerald-50 border-emerald-300 text-emerald-900',
      warn: 'bg-amber-50 border-amber-300 text-amber-900',
      err: 'bg-rose-50 border-rose-300 text-rose-900'
    };
    inner.className = `px-4 py-3 rounded-lg border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 shadow-xs ${cls[level] || cls.info}`;
    label.textContent = msg;
    bar.classList.remove('hidden');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function copyTextFallback(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(okMsg, 'ok');
    } catch (_) {
      showToast('Hãy bôi đen chuỗi và nhấn Ctrl+C để sao chép.', 'warn');
    }
    document.body.removeChild(ta);
  }

  // ===========================================================================
  // ĐIỀU HƯỚNG TAB
  // ===========================================================================
  function activateTab(tabName) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.className = active
        ? 'nav-tab px-4 py-2.5 rounded-t-lg text-xs sm:text-sm font-bold border border-b-0 bg-surface text-royal border-line transition cursor-pointer whitespace-nowrap flex items-center gap-2 shadow-2xs'
        : 'nav-tab px-4 py-2.5 rounded-t-lg text-xs sm:text-sm font-semibold border border-transparent text-slate-600 hover:text-navydeep hover:bg-white/60 transition cursor-pointer whitespace-nowrap flex items-center gap-2';
    });
    document.querySelectorAll('.tab-view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `tab-${tabName}`);
    });
  }

  // ===========================================================================
  // TAB 1: NÉN TỆP / THƯ MỤC
  // ===========================================================================
  function renderQueue() {
    const list = document.getElementById('compressQueueList');
    const label = document.getElementById('compressQueueLabel');
    const total = appState.queue.reduce((s, item) => s + item.file.size, 0);
    label.textContent = `Danh sách tệp chờ nén (${appState.queue.length} tệp · ${formatSize(total)})`;

    if (appState.queue.length === 0) {
      list.innerHTML = '<div class="p-4 text-center text-xs text-slate-500">Chưa có tệp nào được chọn.</div>';
      return;
    }

    list.innerHTML = appState.queue
      .map((item, idx) => `
        <div class="px-3.5 py-2 flex items-center justify-between gap-3 text-xs hover:bg-blue-50/70">
          <span class="font-mono font-medium text-navydeep truncate">${escapeHtml(item.relPath)}</span>
          <div class="flex items-center gap-3 shrink-0">
            <span class="font-mono text-slate-500">${formatSize(item.file.size)}</span>
            <button type="button" data-del-q="${idx}" class="text-crimsonbadge hover:underline font-semibold cursor-pointer">Xóa</button>
          </div>
        </div>
      `)
      .join('');

    list.querySelectorAll('[data-del-q]').forEach((b) => {
      b.addEventListener('click', () => {
        appState.queue.splice(Number(b.dataset.delQ), 1);
        renderQueue();
      });
    });
  }

  function pushFilesToQueue(fileList) {
    for (const f of fileList) {
      const relPath = f.webkitRelativePath && f.webkitRelativePath.trim() ? f.webkitRelativePath : f.name;
      const found = appState.queue.findIndex((x) => x.relPath === relPath);
      if (found >= 0) appState.queue[found] = { relPath, file: f };
      else appState.queue.push({ relPath, file: f });
    }
    renderQueue();
  }

  async function walkFileSystemEntry(entry, prefix = '') {
    if (entry.isFile) {
      return new Promise((resolve) => {
        entry.file((file) => resolve([{ relPath: prefix + file.name, file }]), () => resolve([]));
      });
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const all = [];
      const pump = () =>
        new Promise((resolve) => {
          const readBatch = () => {
            reader.readEntries((entries) => {
              if (!entries.length) resolve(all);
              else {
                all.push(...entries);
                readBatch();
              }
            }, () => resolve(all));
          };
          readBatch();
        });
      const children = await pump();
      let out = [];
      for (const ch of children) {
        out = out.concat(await walkFileSystemEntry(ch, `${prefix}${entry.name}/`));
      }
      return out;
    }
    return [];
  }

  // ===========================================================================
  // TAB 2: QUÉT RỦI RO & GIẢI NÉN AN TOÀN
  // ===========================================================================
  async function analyzeArchive(arrayBuffer, filename) {
    const rep = await KerSealArchive.inspectArchiveBuffer(arrayBuffer, filename, formatSize);
    appState.inspected = rep;
    document.getElementById('chkOverrideRisk').checked = false;
    renderExtractReport();
  }

  function renderExtractReport() {
    const rep = appState.inspected;
    if (!rep) return;

    document.getElementById('extractReportPanel').classList.remove('hidden');
    document.getElementById('repArchiveName').textContent = rep.filename;
    document.getElementById('repFormatBadge').textContent = rep.formatLabel;
    document.getElementById('repArchiveSha').textContent = `SHA-256: ${rep.sha}`;

    document.getElementById('repCount').textContent = `${rep.entries.length} mục`;
    document.getElementById('repCompSize').textContent = formatSize(rep.compBytes);
    document.getElementById('repUncompSize').textContent = formatSize(rep.totalUncomp);
    document.getElementById('repRatio').textContent = `${rep.ratio.toFixed(2)}x`;

    const badge = document.getElementById('repRiskBadge');
    const alertsBox = document.getElementById('repAlertsContainer');
    const overrideBox = document.getElementById('overrideRiskBox');

    if (rep.alerts.length === 0) {
      badge.textContent = 'AN TOÀN';
      badge.className = 'text-xs font-bold px-2.5 py-0.5 rounded border bg-emerald-100 text-emerald-800 border-emerald-300';
      alertsBox.innerHTML = `
        <div class="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          Gói lưu trữ an toàn: không phát hiện đuôi giả mạo, đường dẫn thoát thư mục (..) hay bất thường tỷ lệ nén.
        </div>
      `;
      overrideBox.classList.add('hidden');
    } else {
      badge.textContent = `${rep.alerts.length} CẢNH BÁO`;
      badge.className = 'text-xs font-bold px-2.5 py-0.5 rounded border bg-rose-100 text-rose-800 border-rose-300';
      alertsBox.innerHTML = rep.alerts
        .map((a) => `
          <div class="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900">
            ${escapeHtml(a)}
          </div>
        `)
        .join('');
      overrideBox.classList.remove('hidden');
    }

    renderExtractEntries();
  }

  function renderExtractEntries() {
    const rep = appState.inspected;
    if (!rep) return;

    const allowRisk = document.getElementById('chkOverrideRisk').checked;
    const box = document.getElementById('repEntriesContainer');

    if (rep.entries.length === 0) {
      box.innerHTML = '<div class="p-4 text-center text-xs text-slate-500">Không có tệp thành phần nào để liệt kê.</div>';
      return;
    }

    box.innerHTML = rep.entries
      .map((e, idx) => {
        const permitted = !e.corrupt && e.data && (!e.risky || allowRisk);
        const tag = e.corrupt
          ? '<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-300">Lỗi nén</span>'
          : e.risky
            ? '<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">Cảnh báo</span>'
            : '<span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">An toàn</span>';

        const actionControl = e.corrupt
          ? '<span class="text-[11px] font-mono text-slate-400">Hỏng dữ liệu</span>'
          : permitted
            ? `<button type="button" data-save-entry="${idx}" class="px-3 py-1 rounded-lg text-xs font-bold bg-royal hover:bg-royalhover text-white cursor-pointer">Tải tệp</button>`
            : '<span class="text-[11px] font-bold text-rose-700">Đã chặn</span>';

        return `
          <div class="px-5 py-3 flex items-center justify-between gap-3 hover:bg-cardblue">
            <div class="min-w-0 flex-1">
              <div class="font-mono text-xs font-semibold text-navydeep break-all">${escapeHtml(e.name)}</div>
              <div class="flex items-center gap-2 mt-1 flex-wrap">
                <span class="font-mono text-[11px] text-slate-500">${formatSize(e.uncomp)}</span>
                ${tag}
              </div>
            </div>
            <div class="shrink-0">${actionControl}</div>
          </div>
        `;
      })
      .join('');

    box.querySelectorAll('[data-save-entry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = rep.entries[Number(btn.dataset.saveEntry)];
        if (!item || !item.data) return;
        const outName = KerSealValidator.cleanBaseName(item.name);
        downloadBlob(new Blob([item.data]), outName);
      });
    });
  }

  // ===========================================================================
  // TAB 3: XÁC MINH SHA-256
  // ===========================================================================
  async function loadFileIntoShaTab(file) {
    const buf = await file.arrayBuffer();
    const digest = await KerSealCrypto.sha256Hex(buf);
    document.getElementById('shaFileName').textContent = file.name;
    document.getElementById('shaFileSize').textContent = formatSize(file.size);
    document.getElementById('shaActualDisplay').textContent = digest;
    document.getElementById('shaVerifyBox').classList.remove('hidden');
    document.getElementById('shaCompareResult').classList.add('hidden');

    if (document.getElementById('shaExpectedInput').value.trim()) {
      runShaComparison();
    }
  }

  function runShaComparison() {
    const actual = document.getElementById('shaActualDisplay').textContent.trim().toLowerCase();
    const rawExpected = document.getElementById('shaExpectedInput').value.trim().split(/\s+/)[0].toLowerCase();
    const box = document.getElementById('shaCompareResult');

    if (!actual) return;
    if (!rawExpected) {
      showToast('Hãy nhập mã SHA-256 kỳ vọng để đối chiếu.', 'warn');
      return;
    }

    box.classList.remove('hidden');
    if (actual === rawExpected) {
      box.className = 'rounded-lg border border-emerald-300 bg-emerald-50 p-3.5 text-xs sm:text-sm font-bold text-emerald-900';
      box.textContent = 'KHỚP HOÀN TOÀN — Tệp toàn vẹn, không bị thay đổi hoặc lỗi dữ liệu.';
    } else {
      box.className = 'rounded-lg border border-rose-300 bg-rose-50 p-3.5 text-xs sm:text-sm font-bold text-rose-900';
      box.textContent = 'KHÔNG KHỚP — Cảnh báo tệp đã bị chỉnh sửa hoặc sai lệch mã băm.';
    }
  }

  // ===========================================================================
  // TAB 4: PHỤC HỒI TỪNG PHẦN TỆP .ZIP LỖI
  // ===========================================================================
  async function recoverCorruptedZip(arrayBuffer, filename) {
    const result = await KerSealArchive.recoverCorruptedZipBuffer(arrayBuffer);
    if (result.unrecognized) {
      showToast(`Không nhận diện được cấu trúc ZIP có thể phục hồi trong "${filename}".`, 'err');
      return;
    }

    const { recovered, failed, bundleBlob } = result;
    document.getElementById('recoverResultPanel').classList.remove('hidden');
    document.getElementById('recTitle').textContent = `Kết quả phục hồi: ${filename}`;
    document.getElementById('recSummary').textContent = `Cứu được ${recovered.length} tệp · Ghi nhận ${failed.length} mục lỗi.`;
    document.getElementById('recOkCount').textContent = String(recovered.length);
    document.getElementById('recFailCount').textContent = String(failed.length);

    const okList = document.getElementById('recOkList');
    okList.innerHTML = recovered.length
      ? recovered
          .map((r, i) => `
            <div class="bg-white border border-emerald-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-mono font-bold text-navydeep truncate">${escapeHtml(r.name)}</div>
                <div class="font-mono text-[11px] text-emerald-700">${formatSize(r.bytes.byteLength)}</div>
              </div>
              <button type="button" data-rec-save="${i}" class="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer shrink-0">
                Tải
              </button>
            </div>
          `)
          .join('')
      : '<div class="text-slate-600">Không có tệp lành nào được cứu.</div>';

    okList.querySelectorAll('[data-rec-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = recovered[Number(btn.dataset.recSave)];
        if (item) downloadBlob(new Blob([item.bytes]), item.name);
      });
    });

    const failList = document.getElementById('recFailList');
    failList.innerHTML = failed.length
      ? failed
          .map((f) => `
            <div class="bg-white border border-rose-200 rounded-lg p-2.5">
              <div class="font-mono font-bold text-rose-800 truncate">${escapeHtml(f.name)}</div>
              <div class="text-[11px] text-slate-600 mt-0.5">${escapeHtml(f.reason)}</div>
            </div>
          `)
          .join('')
      : '<div class="text-slate-600">Không có mục bị lỗi.</div>';

    const dlBundleBtn = document.getElementById('btnDownloadRecoveredZip');
    if (bundleBlob) {
      appState.recoveredZipBlob = bundleBlob;
      appState.recoveredZipName = `recovered_${filename.replace(/\.[^.]+$/, '')}.zip`;
      dlBundleBtn.classList.remove('hidden');
    } else {
      dlBundleBtn.classList.add('hidden');
    }
  }

  // ===========================================================================
  // ĐĂNG KÝ TẤT CẢ SỰ KIỆN GIAO DIỆN
  // ===========================================================================
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    });

    document.getElementById('btnCloseToast').addEventListener('click', () => {
      document.getElementById('toastBar').classList.add('hidden');
    });

    // Tab 1: Nén
    document.getElementById('btnSelectFiles').addEventListener('click', () => document.getElementById('filePickerCompress').click());
    document.getElementById('btnSelectFolder').addEventListener('click', () => document.getElementById('folderPickerCompress').click());
    document.getElementById('filePickerCompress').addEventListener('change', (e) => {
      if (e.target.files) pushFilesToQueue(e.target.files);
      e.target.value = '';
    });
    document.getElementById('folderPickerCompress').addEventListener('change', (e) => {
      if (e.target.files) pushFilesToQueue(e.target.files);
      e.target.value = '';
    });

    document.getElementById('btnClearQueue').addEventListener('click', () => {
      appState.queue = [];
      renderQueue();
      document.getElementById('compressOutputBox').classList.add('hidden');
    });

    const dropCompress = document.getElementById('dropCompress');
    dropCompress.addEventListener('click', () => document.getElementById('filePickerCompress').click());
    dropCompress.addEventListener('dragover', (e) => { e.preventDefault(); dropCompress.classList.add('dropzone-active'); });
    dropCompress.addEventListener('dragleave', () => dropCompress.classList.remove('dropzone-active'));
    dropCompress.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropCompress.classList.remove('dropzone-active');
      const items = e.dataTransfer && e.dataTransfer.items;
      if (items && items.length && items[0].webkitGetAsEntry) {
        let collected = [];
        for (const it of items) {
          const entry = it.webkitGetAsEntry();
          if (entry) collected = collected.concat(await walkFileSystemEntry(entry, ''));
        }
        if (collected.length) {
          for (const item of collected) {
            const idx = appState.queue.findIndex((x) => x.relPath === item.relPath);
            if (idx >= 0) appState.queue[idx] = item;
            else appState.queue.push(item);
          }
          renderQueue();
          return;
        }
      }
      if (e.dataTransfer && e.dataTransfer.files) pushFilesToQueue(e.dataTransfer.files);
    });

    document.getElementById('btnStartCompress').addEventListener('click', async () => {
      if (appState.queue.length === 0) {
        showToast('Vui lòng chọn ít nhất một tệp hoặc thư mục để nén.', 'warn');
        return;
      }

      const btn = document.getElementById('btnStartCompress');
      btn.disabled = true;
      btn.textContent = 'Đang nén...';

      try {
        const level = Number(document.getElementById('deflateLevel').value);
        const { zipBuffer, rawTotal } = await KerSealArchive.compressQueueToZip(appState.queue, level);
        let finalBuffer = zipBuffer;

        let baseZipName = document.getElementById('zipOutputName').value.trim() || 't07_kerseal_goi_du_lieu.zip';
        if (!baseZipName.toLowerCase().endsWith('.zip')) baseZipName += '.zip';

        const pwd = document.getElementById('compressPassword').value;
        let finalName = baseZipName;
        let lockStatus = 'Không khóa mật khẩu';

        if (pwd && pwd.length > 0) {
          finalBuffer = await KerSealCrypto.encryptBytesWithPassword(finalBuffer, baseZipName, pwd);
          finalName = `${baseZipName}.kseal`;
          lockStatus = 'Đã khóa AES-256-GCM';
        }

        const sha = await KerSealCrypto.sha256Hex(finalBuffer);
        appState.createdZipBlob = new Blob([finalBuffer], { type: 'application/octet-stream' });
        appState.createdZipName = finalName;
        appState.createdZipSha = sha;

        document.getElementById('outFileLabel').textContent = finalName;
        document.getElementById('outSizeLabel').textContent = `${formatSize(rawTotal)} → ${formatSize(finalBuffer.byteLength)}`;
        document.getElementById('outLockLabel').textContent = lockStatus;
        document.getElementById('outShaLabel').textContent = sha;
        document.getElementById('compressOutputBox').classList.remove('hidden');

        showToast(`Đã tạo gói "${finalName}" thành công kèm mã SHA-256.`, 'ok');
      } catch (err) {
        showToast(`Lỗi khi nén: ${err.message}`, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Thực hiện nén';
      }
    });

    document.getElementById('btnDownloadCreated').addEventListener('click', () => {
      if (appState.createdZipBlob) downloadBlob(appState.createdZipBlob, appState.createdZipName);
    });

    document.getElementById('btnCopyOutSha').addEventListener('click', () => {
      if (appState.createdZipSha) copyTextFallback(appState.createdZipSha, 'Đã sao chép mã SHA-256.');
    });

    document.getElementById('btnDownloadOutShaFile').addEventListener('click', () => {
      if (!appState.createdZipSha) return;
      downloadBlob(
        new Blob([`${appState.createdZipSha}  ${appState.createdZipName}\n`], { type: 'text/plain;charset=utf-8' }),
        `${appState.createdZipName}.sha256`
      );
    });

    document.getElementById('btnInspectCreated').addEventListener('click', async () => {
      if (!appState.createdZipBlob) return;
      const buf = await appState.createdZipBlob.arrayBuffer();
      activateTab('extract');
      await analyzeArchive(buf, appState.createdZipName);
    });

    // Tab 2: Quét & Giải nén
    document.getElementById('chkOverrideRisk').addEventListener('change', renderExtractEntries);

    document.getElementById('btnDownloadCleanZip').addEventListener('click', async () => {
      const rep = appState.inspected;
      if (!rep) return;

      const built = await KerSealArchive.buildCleanZipBlob(rep.entries);
      if (!built) {
        showToast('Không có mục an toàn nào để đóng gói thành tệp .ZIP sạch.', 'warn');
        return;
      }

      const outName = `clean_${rep.filename.replace(/\.[^.]+$/, '')}.zip`;
      downloadBlob(built.blob, outName);
      showToast(`Đã tải xuống gói sạch "${outName}".`, 'ok');
    });

    document.getElementById('btnPickArchiveExtract').addEventListener('click', () => document.getElementById('filePickerExtract').click());
    document.getElementById('filePickerExtract').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) await analyzeArchive(await f.arrayBuffer(), f.name);
      e.target.value = '';
    });

    const dropExtract = document.getElementById('dropExtract');
    dropExtract.addEventListener('click', () => document.getElementById('filePickerExtract').click());
    dropExtract.addEventListener('dragover', (e) => { e.preventDefault(); dropExtract.classList.add('dropzone-active'); });
    dropExtract.addEventListener('dragleave', () => dropExtract.classList.remove('dropzone-active'));
    dropExtract.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropExtract.classList.remove('dropzone-active');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) await analyzeArchive(await f.arrayBuffer(), f.name);
    });

    // Tab 3: SHA-256
    document.getElementById('btnPickShaFile').addEventListener('click', () => document.getElementById('filePickerSha').click());
    document.getElementById('filePickerSha').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) await loadFileIntoShaTab(f);
      e.target.value = '';
    });

    const dropSha = document.getElementById('dropSha');
    dropSha.addEventListener('click', () => document.getElementById('filePickerSha').click());
    dropSha.addEventListener('dragover', (e) => { e.preventDefault(); dropSha.classList.add('dropzone-active'); });
    dropSha.addEventListener('dragleave', () => dropSha.classList.remove('dropzone-active'));
    dropSha.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropSha.classList.remove('dropzone-active');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) await loadFileIntoShaTab(f);
    });

    document.getElementById('btnRunShaCompare').addEventListener('click', runShaComparison);
    document.getElementById('btnCopyShaActual').addEventListener('click', () => {
      const val = document.getElementById('shaActualDisplay').textContent.trim();
      if (val) copyTextFallback(val, 'Đã sao chép mã SHA-256.');
    });

    // Tab 4: Phục hồi
    document.getElementById('btnDownloadRecoveredZip').addEventListener('click', () => {
      if (appState.recoveredZipBlob) downloadBlob(appState.recoveredZipBlob, appState.recoveredZipName);
    });

    document.getElementById('btnPickRecoverFile').addEventListener('click', () => document.getElementById('filePickerRecover').click());
    document.getElementById('filePickerRecover').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) await recoverCorruptedZip(await f.arrayBuffer(), f.name);
      e.target.value = '';
    });

    const dropRecover = document.getElementById('dropRecover');
    dropRecover.addEventListener('click', () => document.getElementById('filePickerRecover').click());
    dropRecover.addEventListener('dragover', (e) => { e.preventDefault(); dropRecover.classList.add('dropzone-active'); });
    dropRecover.addEventListener('dragleave', () => dropRecover.classList.remove('dropzone-active'));
    dropRecover.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropRecover.classList.remove('dropzone-active');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) await recoverCorruptedZip(await f.arrayBuffer(), f.name);
    });

    // Tab 5: Khóa / Mở mật khẩu
    document.getElementById('btnPickLockTarget').addEventListener('click', () => document.getElementById('filePickerLock').click());
    document.getElementById('filePickerLock').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) {
        appState.lockTargetFile = f;
        document.getElementById('lockSelectedInfo').textContent = `${f.name} (${formatSize(f.size)})`;
      }
      e.target.value = '';
    });

    document.getElementById('btnExecuteLock').addEventListener('click', async () => {
      if (!appState.lockTargetFile) {
        showToast('Vui lòng chọn tệp cần đặt mật khẩu.', 'warn');
        return;
      }
      const p1 = document.getElementById('lockPassInput').value;
      const p2 = document.getElementById('lockPassConfirm').value;
      if (!p1) {
        showToast('Vui lòng nhập mật khẩu bảo vệ.', 'warn');
        return;
      }
      if (p1 !== p2) {
        showToast('Mật khẩu nhập lại không khớp.', 'err');
        return;
      }

      try {
        const buf = await appState.lockTargetFile.arrayBuffer();
        const encryptedBuf = await KerSealCrypto.encryptBytesWithPassword(buf, appState.lockTargetFile.name, p1);
        const outName = `${appState.lockTargetFile.name}.kseal`;
        downloadBlob(new Blob([encryptedBuf], { type: 'application/octet-stream' }), outName);
        showToast(`Đã tạo gói bảo vệ "${outName}".`, 'ok');
      } catch (err) {
        showToast(`Lỗi mã hóa: ${err.message}`, 'err');
      }
    });

    document.getElementById('btnPickUnlockTarget').addEventListener('click', () => document.getElementById('filePickerUnlock').click());
    document.getElementById('filePickerUnlock').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) {
        appState.unlockTargetFile = f;
        document.getElementById('unlockSelectedInfo').textContent = `${f.name} (${formatSize(f.size)})`;
      }
      e.target.value = '';
    });

    document.getElementById('btnExecuteUnlock').addEventListener('click', async () => {
      const note = document.getElementById('unlockStatusNote');
      if (!appState.unlockTargetFile) {
        showToast('Vui lòng chọn tệp .kseal cần mở khóa.', 'warn');
        return;
      }
      const pwd = document.getElementById('unlockPassInput').value;
      if (!pwd) {
        showToast('Vui lòng nhập mật khẩu giải mã.', 'warn');
        return;
      }

      try {
        const buf = await appState.unlockTargetFile.arrayBuffer();
        const restored = await KerSealCrypto.decryptKsealBuffer(buf, pwd);
        downloadBlob(new Blob([restored.plainBuffer]), restored.origName);

        note.classList.remove('hidden');
        note.className = 'rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900';
        note.textContent = `Giải mã thành công! Đã tải xuống tệp gốc "${restored.origName}" (${formatSize(restored.plainBuffer.byteLength)}).`;
        showToast(`Đã mở khóa thành công tệp "${restored.origName}".`, 'ok');
      } catch (err) {
        note.classList.remove('hidden');
        note.className = 'rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-900';
        note.textContent = `Thất bại: ${err.message}`;
        showToast(err.message, 'err');
      }
    });
  }

  setupLogoFallback();
  bindEvents();
})();