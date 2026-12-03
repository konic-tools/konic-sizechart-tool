// ==UserScript==
// @name         Konic Size Chart Tool
// @namespace    https://github.com/phatnguyen3394/konic-sizechart-tool
// @homepageURL  https://github.com/konic-tools/konic-sizechart-tool
// @version      0.1.8
// @description  1-click: tạo/cập nhật size chart ShopBase từ Google Sheet, rồi gắn tag size chart cho sản phẩm bằng Bulk Update.
// @author       Konic
// @match        https://*.onshopbase.com/admin/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      docs.google.com
// @connect      googleusercontent.com
// @updateURL    https://raw.githubusercontent.com/konic-tools/konic-sizechart-tool/main/konic-sizechart.user.js
// @downloadURL  https://raw.githubusercontent.com/konic-tools/konic-sizechart-tool/main/konic-sizechart.user.js
// ==/UserScript==

/*
 * CÁCH ĐỌC FILE NÀY
 * -----------------
 * 1. CONFIG      : mọi chữ trên nút, placeholder, đường dẫn, timeout của ShopBase.
 *                  ShopBase đổi giao diện -> sửa ở đây trước, không phải sửa logic.
 * 2. Core        : hàm thuần (đọc CSV, đọc link Sheet, kiểm tra dữ liệu). Có test trong /test.
 * 3. Dom         : tìm phần tử, điền ô, bấm nút, chờ phần tử xuất hiện.
 * 4. Store / Log : lưu tiến trình và log vào bộ nhớ Tampermonkey (sống qua reload trang).
 * 5. Steps       : các bước tự động cho 1 size chart (find -> fill -> readTag -> bulk).
 * 6. Runner      : chạy lần lượt các dòng, chống chạy trùng, dừng/tiếp tục.
 * 7. Panel       : giao diện người dùng.
 *
 * VÌ SAO LÀM KIỂU "MÁY TRẠNG THÁI"
 * Mỗi lần trang tải lại, userscript chạy lại từ đầu và mất hết biến trong bộ nhớ.
 * Vì vậy sau mỗi bước, tool ghi "đang ở dòng nào, bước nào" vào GM storage.
 * Khi trang mở lại, Runner đọc trạng thái đó và chạy tiếp đúng bước dở.
 */

(function () {
  'use strict';

  // ===========================================================================
  // 1. CONFIG
  // ===========================================================================
  const CONFIG = {
    version: '0.1.8',
    sheet: {
      // Tên cột trong Sheet (so sánh không phân biệt hoa thường, bỏ khoảng trắng 2 đầu).
      styleHeaders: ['product type', 'style'],
      htmlHeaders: ['html'],
      maxHeaderSearchRows: 5,
    },
    shopbase: {
      listPath: '/admin/size-chart',
      addPath: '/admin/size-chart/add',
      editPathRe: /\/admin\/size-chart\/edit\/(\d+)/,
      bulkPathRe: /\/admin\/bulk-updates/,
      bulkListPathRe: /\/admin\/bulk-updates(-v\d+)?\/?$/,
      bulkFallbackPath: '/admin/bulk-updates-v3/new',
      styleMaxLength: 255,
      tagPrefix: 'sc-',
      // Chữ trong thông báo lỗi của ShopBase cho biết trùng tên
      duplicateErrorRe: /already|exist|duplicate|taken|đã tồn tại|trùng/i,
      text: {
        createButton: 'Create Size Chart',
        saveButton: 'Save',
        assignButton: 'Assign to products',
        filterSection: 'Filter products',
        actionSection: 'Action',
        fieldProductType: 'Product type',
        fieldDefault: 'Product tag',
        opEqual: 'is equal to',
        addActionButton: 'Add action',
        selectAction: 'Select an action',
        modalAddButton: 'Add',
        actionAddTags: 'Add tags',
        applyBulkButton: 'Apply bulk update',
        previewTitle: 'Preview Bulk Update',
        noMatch: 'No Product matches',
        discardButton: 'Discard',
        bulkCreatedToast: 'Your bulk update was created',
        emptyList: 'You have no size chart yet',
      },
      placeholder: {
        style: 'Size chart style',
        listSearch: 'Search size charts',
        filterValue: 'Value',
        actionSearch: 'Search action',
        tagInput: 'track-id',
      },
    },
    timeout: {
      default: 30000, // chờ 1 phần tử bình thường
      pageLoad: 45000, // chờ trang mới tải xong
      settle: 1200, // trang "đứng yên" bao lâu thì coi như tải xong kết quả tìm kiếm
      applyDone: 90000, // chờ Bulk update nhận lệnh
      userApply: 10 * 60000, // chế độ "tôi tự bấm Apply": chờ tối đa 10 phút
      stepMax: 4 * 60000, // 1 bước chạy quá lâu thì báo lỗi, không đứng im
      heartbeat: 15000, // tab khác im lặng quá lâu thì coi như đã chết
    },
    storageKeys: {
      sheetUrl: 'konic.sheetUrl',
      state: 'konic.state',
      logs: 'konic.logs',
      options: 'konic.options',
    },
    maxLogLines: 3000,
  };

  // ===========================================================================
  // 2. CORE (hàm thuần, không đụng DOM, có test)
  // ===========================================================================
  const Core = {
    /** Đọc CSV chuẩn RFC 4180: có ngoặc kép, dấu phẩy và xuống dòng trong ô. */
    parseCSV(text) {
      const rows = [];
      let row = [];
      let field = '';
      let inQuotes = false;
      const s = String(text || '').replace(/^﻿/, '');
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (inQuotes) {
          if (c === '"') {
            if (s[i + 1] === '"') {
              field += '"';
              i++;
            } else {
              inQuotes = false;
            }
          } else {
            field += c;
          }
        } else if (c === '"') {
          inQuotes = true;
        } else if (c === ',') {
          row.push(field);
          field = '';
        } else if (c === '\n' || c === '\r') {
          if (c === '\r' && s[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += c;
        }
      }
      if (field !== '' || row.length > 0) {
        row.push(field);
        rows.push(row);
      }
      return rows;
    },

    /**
     * Đổi link Google Sheet (link /edit mà khách copy) thành link tải CSV.
     * Giữ đúng tab (gid) nếu link có; không có thì lấy tab đầu tiên.
     */
    toCsvUrl(sheetUrl) {
      const url = String(sheetUrl || '').trim();
      const m = url.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
      if (!m) return { error: 'Link không phải Google Sheet (cần dạng docs.google.com/spreadsheets/d/...)' };
      const gidMatch = url.match(/[#?&]gid=(\d+)/);
      const gid = gidMatch ? gidMatch[1] : '0';
      return {
        id: m[1],
        gid,
        url: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`,
      };
    },

    normalize(s) {
      return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
    },

    /** Tìm dòng tiêu đề và vị trí cột Style / HTML trong vài dòng đầu. */
    findHeader(rows, cfg = CONFIG.sheet) {
      const limit = Math.min(rows.length, cfg.maxHeaderSearchRows);
      for (let r = 0; r < limit; r++) {
        const cells = rows[r].map(Core.normalize);
        const styleCol = cells.findIndex((c) => cfg.styleHeaders.includes(c));
        const htmlCol = cells.findIndex((c) => cfg.htmlHeaders.includes(c));
        if (styleCol !== -1 && htmlCol !== -1) return { headerRow: r, styleCol, htmlCol };
      }
      return null;
    },

    /**
     * Biến dữ liệu Sheet thành danh sách size chart.
     * Mỗi mục có valid=false kèm lý do nếu không chạy được (tool sẽ không cho chọn).
     * Style chỉ bỏ khoảng trắng ở 2 đầu, còn lại giữ nguyên, vì Bulk Update lọc "is equal to".
     */
    mapSheet(rows, cfg = CONFIG.sheet, styleMaxLength = CONFIG.shopbase.styleMaxLength) {
      const header = Core.findHeader(rows, cfg);
      if (!header) {
        return {
          error: `Không thấy cột tiêu đề. Cần có cột "${cfg.styleHeaders[0]}" và "${cfg.htmlHeaders[0]}" trong ${cfg.maxHeaderSearchRows} dòng đầu.`,
          items: [],
        };
      }
      const items = [];
      const seen = new Map();
      for (let r = header.headerRow + 1; r < rows.length; r++) {
        const style = String(rows[r][header.styleCol] || '').trim();
        const html = String(rows[r][header.htmlCol] || '').trim();
        if (!style && !html) continue; // dòng trống hoàn toàn: bỏ qua im lặng
        const item = { row: r + 1, style, html, valid: true, reason: '' };
        const key = style.toLowerCase();
        if (!style) {
          item.valid = false;
          item.reason = 'Thiếu Product Type';
        } else if (style.length > styleMaxLength) {
          item.valid = false;
          item.reason = `Product Type dài quá ${styleMaxLength} ký tự`;
        } else if (!html) {
          item.valid = false;
          item.reason = 'Thiếu HTML';
        } else if (!Core.looksLikeHtml(html)) {
          item.valid = false;
          item.reason = 'Cột HTML không giống HTML (không có thẻ <...>)';
        } else if (seen.has(key)) {
          item.valid = false;
          item.reason = `Trùng Product Type với dòng ${seen.get(key)}`;
        }
        if (style && !seen.has(key)) seen.set(key, item.row);
        items.push(item);
      }
      return { items, header };
    },

    /**
     * Làm sạch HTML trước khi dán:
     * - Copy ô Google Sheet có xuống dòng thì Sheets bọc cả ô trong "..." và nhân đôi mọi dấu " thành "".
     *   Nếu HTML có dạng đó: bỏ ngoặc kép ở đầu/cuối và đổi "" về ".
     * - Bỏ khoảng trắng thừa ở 2 đầu.
     */
    cleanHtml(s) {
      let h = String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim(); // xuống dòng Windows -> \n
      const wrapped = h.length >= 2 && h.startsWith('"') && h.endsWith('"');
      if (wrapped || /=""[^"]/.test(h)) {
        if (wrapped) h = h.slice(1, -1);
        h = h.replace(/""/g, '"').trim();
      }
      return h;
    },

    looksLikeHtml(s) {
      return /<[a-z][\s\S]*>/i.test(String(s || ''));
    },

    /** Trong danh sách giá trị ô input, lấy cái là tag size chart (bắt đầu bằng "sc-"). */
    pickChartTag(values, prefix = CONFIG.shopbase.tagPrefix) {
      for (const v of values) {
        const t = String(v || '').trim();
        if (t.toLowerCase().startsWith(prefix)) return t;
      }
      return null;
    },

    chartIdFromPath(pathname, re = CONFIG.shopbase.editPathRe) {
      const m = String(pathname || '').match(re);
      return m ? m[1] : null;
    },

    /** Chuỗi so khớp chữ trên nút: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
    textMatches(actual, expected, exact = true) {
      const a = Core.normalize(actual);
      const e = Core.normalize(expected);
      return exact ? a === e : a.includes(e);
    },

    /** Tóm tắt kết quả cuối lượt chạy. */
    summarize(jobs) {
      const count = { done: 0, skipped: 0, error: 0, pending: 0 };
      for (const j of jobs) {
        if (j.status === 'done') count.done++;
        else if (j.status === 'skipped') count.skipped++;
        else if (j.status === 'error') count.error++;
        else count.pending++;
      }
      return count;
    },

    formatLogLine(entry) {
      const t = new Date(entry.t).toISOString().replace('T', ' ').slice(0, 19);
      return `${t} [${entry.level.toUpperCase()}] ${entry.msg}`;
    },
  };

  // Chạy trong Node (để test) thì chỉ xuất Core, không đụng tới trình duyệt.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Core, CONFIG };
    return;
  }

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ===========================================================================
  // 4. STORE & LOG (đặt trước Dom vì Dom dùng để kiểm tra lệnh Dừng)
  // ===========================================================================
  const Store = {
    get(key, def) {
      const v = GM_getValue(key);
      return v === undefined ? def : v;
    },
    set(key, v) {
      GM_setValue(key, v);
    },
    del(key) {
      GM_deleteValue(key);
    },
    getState() {
      return Store.get(CONFIG.storageKeys.state, null);
    },
    setState(s) {
      Store.set(CONFIG.storageKeys.state, s);
    },
  };

  const Log = {
    listeners: [],
    add(level, msg) {
      const entry = { t: Date.now(), level, msg };
      const logs = Store.get(CONFIG.storageKeys.logs, []);
      logs.push(entry);
      if (logs.length > CONFIG.maxLogLines) logs.splice(0, logs.length - CONFIG.maxLogLines);
      Store.set(CONFIG.storageKeys.logs, logs);
      (level === 'error' ? console.error : console.log)('[Konic]', msg);
      Log.listeners.forEach((fn) => fn(entry));
    },
    info: (m) => Log.add('info', m),
    warn: (m) => Log.add('warn', m),
    error: (m) => Log.add('error', m),
    debug: (m) => Log.add('debug', m),
    all: () => Store.get(CONFIG.storageKeys.logs, []),
    clear: () => Store.set(CONFIG.storageKeys.logs, []),
    download() {
      const text = Log.all().map(Core.formatLogLine).join('\n');
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `konic-sizechart-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    },
  };

  class StepError extends Error {}
  class StopRequested extends Error {}
  class FatalError extends Error {} // lỗi phải dừng cả tool, không cho bỏ qua

  // ===========================================================================
  // 3. DOM HELPERS
  // ===========================================================================
  /*
   * Bộ đếm giờ chạy trong Web Worker.
   * VÌ SAO: khi tab bị ẩn, Chrome kéo setTimeout của trang lên >= 1 giây, sau 5 phút có thể 1 phút.
   * Worker ít bị làm chậm hơn, nên tool vẫn chạy khi khách chuyển sang tab khác.
   *
   * LỖI v0.1.0 (đã sửa): trang ShopBase chặn Worker (CSP) mà KHÔNG báo lỗi ngay, nên sleep() chờ
   * một tin nhắn không bao giờ tới và tool đứng im. Từ v0.1.1, sleep() luôn chạy song song
   * setTimeout thường; cái nào xong trước thì dùng cái đó. Worker hỏng cũng không thể làm treo tool.
   */
  const Timer = (() => {
    let worker = null;
    let workerAlive = false; // chỉ true khi worker đã trả lời thật
    let seq = 0;
    const pending = new Map();
    try {
      const src = 'onmessage=function(e){setTimeout(function(){postMessage(e.data.id)},e.data.ms)}';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = (e) => {
        workerAlive = true;
        const fn = pending.get(e.data);
        pending.delete(e.data);
        if (fn) fn();
      };
      worker.onerror = () => {
        worker = null;
      };
    } catch (e) {
      worker = null;
    }
    return {
      sleep(ms) {
        return new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              resolve();
            }
          };
          setTimeout(finish, ms); // luôn có đường lui
          if (worker) {
            const id = ++seq;
            pending.set(id, finish);
            try {
              worker.postMessage({ id, ms });
            } catch (e) {
              pending.delete(id);
            }
          }
        });
      },
      status: () => (workerAlive ? 'worker' : worker ? 'chưa xác nhận worker' : 'setTimeout thường'),
    };
  })();

  const Dom = {
    isVisible(el) {
      if (!el || !el.isConnected) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return el.getClientRects().length > 0;
    },

    /** Tìm phần tử hiển thị có chữ khớp. Ưu tiên phần tử "sâu nhất" (chữ nằm trực tiếp). */
    findByText(text, { selector = 'button, a, [role="button"], [role="option"], li, span, div, label, p, h1, h2, h3, h4, td', root = document, exact = true } = {}) {
      const nodes = Array.from(root.querySelectorAll(selector)).filter(
        (el) => Dom.isVisible(el) && Core.textMatches(el.textContent, text, exact)
      );
      // bỏ những phần tử chứa phần tử khác cũng khớp (lấy cái trong cùng)
      const inner = nodes.filter((el) => !nodes.some((o) => o !== el && el.contains(o)));
      return inner[0] || null;
    },

    findButton(text, root = document) {
      return Dom.findByText(text, { selector: 'button, a, [role="button"]', root });
    },

    findInput(placeholderPart, root = document) {
      return (
        Array.from(root.querySelectorAll('input, textarea')).find(
          (el) => Dom.isVisible(el) && Core.normalize(el.placeholder).includes(Core.normalize(placeholderPart))
        ) || null
      );
    },

    /** Phần tử bao ngoài (card/section) của một tiêu đề, ví dụ "Filter products". */
    sectionOf(headingText) {
      const h = Dom.findByText(headingText, { selector: 'h1, h2, h3, h4, h5, h6, p, span, div, label, strong' });
      if (!h) return null;
      let el = h;
      for (let i = 0; i < 6 && el.parentElement; i++) {
        el = el.parentElement;
        if (el.querySelector('input, select, button')) return el;
      }
      return el;
    },

    /**
     * Điền giá trị vào ô input theo cách mà Vue/React nhận được.
     * VÌ SAO: gán el.value trực tiếp thì framework không biết giá trị đã đổi.
     */
    setValue(el, value) {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      el.focus();
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    },

    pressEnter(el) {
      for (const type of ['keydown', 'keypress', 'keyup']) {
        el.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13, which: 13 }));
      }
    },

    /** Bấm như người: một số dropdown nghe mousedown chứ không nghe click. */
    click(el) {
      const opts = { bubbles: true, cancelable: true, view: W };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.click();
    },

    isDisabled(el) {
      return !!(el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('is-disabled') || el.classList.contains('disabled'));
    },

    /**
     * Chờ tới khi fn() trả về giá trị "có". Dùng MutationObserver (không bị Chrome làm chậm khi tab ẩn)
     * kết hợp một nhịp kiểm tra dự phòng từ Worker.
     */
    waitFor(fn, label, timeout = CONFIG.timeout.default) {
      return new Promise((resolve, reject) => {
        let done = false;
        const finish = (err, val) => {
          if (done) return;
          done = true;
          obs.disconnect();
          err ? reject(err) : resolve(val);
        };
        const check = () => {
          if (done) return;
          if (Runner.stopRequested()) return finish(new StopRequested('Đã dừng theo yêu cầu'));
          let v;
          try {
            v = fn();
          } catch (e) {
            v = null;
          }
          if (v) finish(null, v);
        };
        const obs = new MutationObserver(check);
        obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
        const started = Date.now();
        const timeoutError = () => new StepError(`Hết ${Math.round(timeout / 1000)} giây mà không thấy: ${label}`);
        // Hẹn giờ hết hạn độc lập: dù vòng kiểm tra bên dưới có kẹt, waitFor vẫn luôn kết thúc.
        setTimeout(() => finish(timeoutError()), timeout + 2000);
        Log.debug(`chờ: ${label} (tối đa ${Math.round(timeout / 1000)}s)`);
        (async () => {
          while (!done) {
            check();
            if (Date.now() - started > timeout) {
              finish(timeoutError());
              return;
            }
            await Timer.sleep(400);
          }
        })();
      }).then((v) => {
        Log.debug(`thấy: ${label}`);
        return v;
      });
    },

    /** Chờ trang ngừng thay đổi trong `quietMs` (dùng sau khi gõ ô tìm kiếm). */
    waitSettled(quietMs = CONFIG.timeout.settle, max = 10000) {
      return new Promise((resolve) => {
        let last = Date.now();
        let done = false;
        const started = Date.now();
        const obs = new MutationObserver(() => (last = Date.now()));
        obs.observe(document.body, { childList: true, subtree: true, characterData: true });
        const finish = () => {
          if (done) return;
          done = true;
          obs.disconnect();
          resolve();
        };
        setTimeout(finish, max + 1000); // không bao giờ chờ quá max
        (async () => {
          while (!done && Date.now() - last < quietMs && Date.now() - started < max) await Timer.sleep(200);
          finish();
        })();
      });
    },

    /**
     * Chọn một lựa chọn trong dropdown, chạy được cả với <select> thật và dropdown tự vẽ.
     * `control` là <select> hoặc phần tử đang hiển thị giá trị hiện tại.
     */
    async choose(control, optionText, label) {
      if (control.tagName === 'SELECT') {
        const opt = Array.from(control.options).find((o) => Core.textMatches(o.textContent, optionText));
        if (!opt) throw new StepError(`Dropdown "${label}" không có lựa chọn "${optionText}"`);
        control.value = opt.value;
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      Dom.click(control);
      const opt = await Dom.waitFor(
        () => {
          const cands = Array.from(document.querySelectorAll('[role="option"], li, .s-dropdown-item, .dropdown-item, option, span, div')).filter(
            (el) => Dom.isVisible(el) && Core.textMatches(el.textContent, optionText) && !control.contains(el)
          );
          return cands.find((el) => !cands.some((o) => o !== el && el.contains(o)));
        },
        `lựa chọn "${optionText}" trong dropdown ${label}`,
        8000
      );
      Dom.click(opt);
    },
  };

  // ===========================================================================
  // 5. STEPS cho 1 size chart
  // ===========================================================================
  const SB = CONFIG.shopbase;
  const T = SB.text;

  const Nav = {
    path: () => location.pathname,
    onList: () => /\/admin\/size-chart\/?$/.test(location.pathname),
    onAdd: () => location.pathname.startsWith(SB.addPath),
    onEdit: () => SB.editPathRe.test(location.pathname),
    onBulk: () => SB.bulkPathRe.test(location.pathname),
    /** Chuyển trang có tải lại. Script sẽ chạy lại và Runner tự tiếp tục từ state. */
    go(path) {
      Runner.selfNavigating = true;
      location.assign(path);
      return new Promise(() => {}); // không bao giờ xong: trang sắp tải lại
    },
  };

  const Steps = {
    /**
     * Bước 1: mở trang danh sách, bấm "Create Size Chart".
     * v0.1.4: chỉ TẠO MỚI, không tìm trước, không cập nhật (theo yêu cầu: tìm trước làm chậm).
     * Trùng tên chỉ được phát hiện khi ShopBase báo lỗi lúc Save (xem bước fill).
     */
    async find(job) {
      if (!Nav.onList()) {
        Log.info('Mở trang danh sách size chart');
        await Nav.go(SB.listPath);
      }
      const createBtn = await Dom.waitFor(() => Dom.findButton(T.createButton), `nút "${T.createButton}"`, CONFIG.timeout.pageLoad);
      job.mode = 'create';
      Log.info(`"${job.style}": bấm "${T.createButton}"`);
      Dom.click(createBtn);
      await Dom.waitFor(() => Nav.onAdd(), 'trang tạo size chart', CONFIG.timeout.pageLoad);
      return 'fill';
    },

    /** Bước 2: điền Style + HTML, Save. ShopBase báo trùng tên thì dừng cả tool. */
    async fill(job) {
      if (!Nav.onAdd()) {
        Log.warn('Không ở trang tạo size chart, quay lại bước đầu');
        return 'find';
      }
      const styleInput = await Dom.waitFor(() => Dom.findInput(SB.placeholder.style), 'ô Style', CONFIG.timeout.pageLoad);
      Dom.setValue(styleInput, job.style);
      Log.info(`Điền Style = "${job.style}"`);

      await Steps.setDescriptionHtml(job.html);

      const saveBtn = await Dom.waitFor(() => {
        const b = Array.from(document.querySelectorAll('button')).find(
          (el) => Dom.isVisible(el) && Core.textMatches(el.textContent, T.saveButton) && !el.closest('.tox-dialog, [role="dialog"]')
        );
        return b && !Dom.isDisabled(b) ? b : null;
      }, `nút "${T.saveButton}" (đang bật)`);
      Dom.click(saveBtn);
      Log.info(`"${job.style}": đã bấm Save`);

      // Chờ 1 trong 2: chuyển sang trang sửa (tạo thành công) hoặc ShopBase hiện lỗi.
      const result = await Dom.waitFor(() => {
        if (Nav.onEdit()) return { ok: true };
        const err = Steps.findSaveError();
        return err ? { ok: false, err } : null;
      }, 'kết quả Save (trang sửa hoặc thông báo lỗi)', CONFIG.timeout.pageLoad).catch(() => ({ ok: false, err: null }));

      if (!result.ok) {
        const detail = result.err ? `ShopBase báo: "${result.err}"` : 'Save không chuyển sang trang sửa';
        const dup = result.err && SB.duplicateErrorRe.test(result.err);
        throw new FatalError(
          dup
            ? `Đã có size chart tên "${job.style}" rồi. ${detail}. Tool dừng.`
            : `Không tạo được size chart "${job.style}" (có thể đã có size chart tên này). ${detail}. Tool dừng.`
        );
      }
      return 'readTag';
    },

    /** Tìm thông báo lỗi ShopBase hiện ra sau khi Save (toast, chữ đỏ dưới ô nhập...). */
    findSaveError() {
      const els = Array.from(document.querySelectorAll('[class*="toast"], [class*="notice"], [class*="error"], [class*="alert"], [role="alert"]'));
      for (const el of els) {
        if (!Dom.isVisible(el)) continue;
        const t = el.textContent.replace(/\s+/g, ' ').trim();
        if (t && t.length < 300 && !/success/i.test(t)) return t;
      }
      return null;
    },

    /**
     * Dán HTML vào ô Description.
     * Cách 1 (chắc nhất): dùng chính trình soạn thảo TinyMCE của trang (editor.setContent).
     * Cách 2 (dự phòng): mở nút Source code, dán vào textarea, bấm Save trong popup (giống thao tác tay).
     */
    async setDescriptionHtml(rawHtml) {
      const html = Core.cleanHtml(rawHtml);
      if (html !== rawHtml) Log.info('Đã làm sạch HTML (bỏ ngoặc kép thừa ở đầu/cuối, đổi "" thành ")');

      // v0.1.5: làm ĐÚNG thao tác tay: bấm nút </> Source code → dán HTML → Save trong popup.
      // (ShopBase không để lộ đối tượng TinyMCE ra ngoài, nên cách gọi editor.setContent không dùng được.)
      const srcBtn = await Dom.waitFor(() => Steps.findSourceCodeButton(), 'nút Source code </> trên thanh công cụ', CONFIG.timeout.pageLoad);
      Log.debug(`nút Source code: <${srcBtn.tagName.toLowerCase()} ${srcBtn.getAttribute('aria-label') || srcBtn.getAttribute('title') || ''}>`);
      Dom.click(srcBtn);

      // Popup "Source Code": tìm ô textarea đang hiện, rồi khung popup chứa nó.
      const ta = await Dom.waitFor(
        () => Array.from(document.querySelectorAll('textarea')).find((t) => Dom.isVisible(t) && !t.closest('#konic-sizechart-host')),
        'ô nhập trong popup Source Code'
      );
      let dialog = ta.closest('.tox-dialog, [role="dialog"]');
      if (!dialog) {
        dialog = ta.parentElement;
        for (let i = 0; i < 8 && dialog && !Dom.findButton(T.saveButton, dialog); i++) dialog = dialog.parentElement;
      }
      if (!dialog) throw new StepError('Không xác định được popup Source Code');

      Dom.setValue(ta, html);
      // So sánh sau khi gộp khoảng trắng: textarea tự đổi xuống dòng \r\n thành \n (lỗi v0.1.6 báo sai vì điểm này).
      const squash = (x) => String(x).replace(/\s+/g, ' ').trim();
      if (!squash(ta.value).startsWith(squash(html).slice(0, 50)) || squash(ta.value).length < squash(html).length * 0.9) {
        throw new StepError(`Dán HTML vào popup Source Code không thành công (ô có ${ta.value.length} ký tự, cần ~${html.length})`);
      }
      Log.debug(`đã dán ${html.length} ký tự vào popup`);
      const ok = await Dom.waitFor(() => Dom.findButton(T.saveButton, dialog), 'nút Save trong popup Source Code');
      Dom.click(ok);
      await Dom.waitFor(() => !ta.isConnected || !Dom.isVisible(ta), 'popup Source Code đóng lại');

      // Kiểm tra trình soạn thảo đã có nội dung. Rỗng thì báo lỗi to, KHÔNG bấm Save trang.
      const body = await Dom.waitFor(() => {
        const b = Steps.editorBody();
        return b && b.innerHTML.replace(/<br[^>]*>|&nbsp;|\s/g, '').length > 20 ? b : null;
      }, 'nội dung HTML hiện trong ô Description', 8000).catch(() => null);
      if (!body) throw new StepError('Ô Description vẫn trống sau khi dán Source Code. Không bấm Save để tránh tạo size chart rỗng.');
      // Báo cho trang biết nội dung đã đổi (để ShopBase lưu đúng nội dung mới).
      for (const type of ['input', 'keyup', 'change', 'blur']) body.dispatchEvent(new Event(type, { bubbles: true }));
      Log.info(`Đã dán HTML vào Description (${body.innerHTML.length} ký tự trong trình soạn thảo)`);
    },

    /** Nút </> trên thanh công cụ trình soạn thảo. */
    findSourceCodeButton() {
      const sel = '[aria-label*="ource code" i], [title*="ource code" i], [data-mce-name="code"], [aria-label*="source" i], [title*="source" i], [data-cmd="html"]';
      return Array.from(document.querySelectorAll(sel)).find((el) => Dom.isVisible(el) && !el.closest('#konic-sizechart-host')) || null;
    },

    /** Phần thân có thể soạn của trình soạn thảo (TinyMCE dùng iframe). */
    editorBody() {
      for (const f of document.querySelectorAll('iframe')) {
        try {
          const b = f.contentDocument && f.contentDocument.body;
          if (b && (b.isContentEditable || b.getAttribute('contenteditable') === 'true' || b.id === 'tinymce')) return b;
        } catch (e) {
          /* iframe khác domain: bỏ qua */
        }
      }
      return Array.from(document.querySelectorAll('[contenteditable="true"]')).find(Dom.isVisible) || null;
    },

    /**
     * Đổi trường lọc từ "Product tag" (mặc định) sang "Product type", điều kiện giữ "is equal to".
     * Chạy được cả khi ShopBase dùng <select> thật lẫn dropdown tự vẽ.
     */
    async setFilterField() {
      const selected = (s) => (s.options[s.selectedIndex] ? s.options[s.selectedIndex].textContent : '');
      const natives = Array.from(document.querySelectorAll('select')).filter(Dom.isVisible);
      const fieldSel = natives.find((s) => Array.from(s.options).some((o) => Core.textMatches(o.textContent, T.fieldProductType)));
      if (fieldSel) {
        Log.debug('Filter dùng <select> thật');
        if (!Core.textMatches(selected(fieldSel), T.fieldProductType)) await Dom.choose(fieldSel, T.fieldProductType, 'trường lọc');
        const opSel = natives.find((s) => s !== fieldSel && Array.from(s.options).some((o) => Core.textMatches(o.textContent, T.opEqual)));
        if (opSel && !Core.textMatches(selected(opSel), T.opEqual)) await Dom.choose(opSel, T.opEqual, 'điều kiện');
        return;
      }
      Log.debug('Filter dùng dropdown tự vẽ');
      if (!Dom.findByText(T.fieldProductType)) {
        const fieldCtl = await Dom.waitFor(() => Dom.findByText(T.fieldDefault), `dropdown trường lọc đang hiện "${T.fieldDefault}"`);
        await Dom.choose(fieldCtl, T.fieldProductType, 'trường lọc');
        await Dom.waitFor(() => Dom.findByText(T.fieldProductType) && !Dom.findByText(T.fieldDefault), `trường lọc đã đổi sang "${T.fieldProductType}"`, 8000);
      }
      if (!Dom.findByText(T.opEqual)) {
        const opCtl = Dom.findByText('is ', { exact: false, selector: 'span, div' });
        if (!opCtl) throw new StepError(`Không thấy dropdown điều kiện "${T.opEqual}"`);
        await Dom.choose(opCtl, T.opEqual, 'điều kiện');
      }
      Log.debug(`Filter: đã chọn "${T.fieldProductType}" + "${T.opEqual}"`);
    },

    /** Bước 3: đọc tag thật mà ShopBase vừa sinh, rồi mở Bulk Update. */
    async readTag(job) {
      if (!Nav.onEdit()) {
        if (job.chartId) await Nav.go(`/admin/size-chart/edit/${job.chartId}`);
        throw new StepError('Không ở trang sửa size chart nên không đọc được tag');
      }
      job.chartId = Core.chartIdFromPath(location.pathname);
      const tag = await Dom.waitFor(
        () => Core.pickChartTag(Array.from(document.querySelectorAll('input')).map((i) => i.value)),
        `ô Tag có giá trị bắt đầu bằng "${SB.tagPrefix}"`,
        CONFIG.timeout.pageLoad
      );
      job.tag = tag;
      Log.info(`"${job.style}": size chart #${job.chartId}, tag = ${tag}`);
      return 'bulk';
    },

    /** Bước 4: Bulk Update. Filter Product type = Style, Action Add tags = tag, Apply. */
    async bulk(job, options) {
      if (!Nav.onBulk()) {
        const assign = Nav.onEdit() ? Dom.findButton(T.assignButton) : null;
        if (assign) {
          Log.info('Bấm "Assign to products" để mở Bulk Update');
          Dom.click(assign);
          await Dom.waitFor(() => Nav.onBulk(), 'trang Bulk Update', CONFIG.timeout.pageLoad);
        } else {
          Log.warn('Không thấy nút Assign to products, mở thẳng trang Bulk Update');
          await Nav.go(SB.bulkFallbackPath);
        }
      }

      // --- Filter ---
      // v0.1.2: không tìm theo tiêu đề "Filter products" nữa (tiêu đề có kèm icon/tooltip nên chữ không khớp).
      // Neo vào chính các ô trong dòng điều kiện: ô "Value" và dropdown đang hiện "Product tag".
      await Dom.waitFor(() => Dom.findInput(SB.placeholder.filterValue), 'ô "Value" trong Filter products', CONFIG.timeout.pageLoad);
      await Dom.waitSettled();
      await Steps.setFilterField();
      const valueInput = await Dom.waitFor(() => Dom.findInput(SB.placeholder.filterValue), 'ô "Value" của filter');
      Dom.setValue(valueInput, job.style);
      await Dom.waitFor(() => valueInput.value === job.style, `ô Value nhận giá trị "${job.style}"`, 5000);
      Log.info(`Filter: Product type is equal to "${job.style}"`);

      // --- Action: Add tags ---
      const addAction = await Dom.waitFor(() => Dom.findButton(T.addActionButton), `nút "${T.addActionButton}"`);
      Dom.click(addAction);
      Log.debug('đã bấm Add action');
      const selectAction = await Dom.waitFor(() => Dom.findByText(T.selectAction, { exact: false, selector: 'div, span, p, button, input' }), `dropdown "${T.selectAction}" trong popup Add action`);
      Dom.click(selectAction);
      const actionSearch = await Dom.waitFor(() => {
        const a = document.activeElement;
        if (a && a.tagName === 'INPUT' && a !== valueInput && Dom.isVisible(a)) return a;
        return Dom.findInput(SB.placeholder.actionSearch) || Dom.findInput('search');
      }, 'ô tìm kiếm action');
      Dom.setValue(actionSearch, 'tag');
      const addTagsOpt = await Dom.waitFor(
        () => Dom.findByText(T.actionAddTags, { selector: 'li, [role="option"], span, div, p, a' }),
        `lựa chọn "${T.actionAddTags}" (nhóm PRODUCT TAG)`
      );
      Dom.click(addTagsOpt);
      Log.debug(`đã chọn "${T.actionAddTags}"`);
      // Popup Add action còn mở, phải bấm nút "Add" của popup thì khung ADD TAGS mới hiện.
      const modalAdd = await Dom.waitFor(() => {
        const b = Dom.findButton(T.modalAddButton);
        return b && !Dom.isDisabled(b) ? b : null;
      }, `nút "${T.modalAddButton}" trong popup Add action`);
      Dom.click(modalAdd);
      Log.debug(`đã bấm "${T.modalAddButton}" trong popup`);

      const tagInput = await Dom.waitFor(() => Dom.findInput(SB.placeholder.tagInput), 'ô nhập tag (placeholder "track-id-xxx") của ADD TAGS');
      Dom.click(tagInput);
      Dom.setValue(tagInput, job.tag);
      const want = Core.normalize(job.tag);
      // Tag mới: ShopBase hiện dòng  Add "<tag>"  để tạo. Tag đã có: hiện đúng tag đó kèm checkbox.
      const addOpt = await Dom.waitFor(() => {
        const cands = Array.from(document.querySelectorAll('li, [role="option"], label, span, div, p, a, button')).filter((el) => {
          if (!Dom.isVisible(el) || el.contains(tagInput)) return false;
          const t = Core.normalize(el.textContent).replace(/[“”]/g, '"');
          return t === `add "${want}"` || t === want;
        });
        return cands.find((el) => !cands.some((o) => o !== el && el.contains(o))) || null;
      }, `dòng Add "${job.tag}" (hoặc tag có sẵn) trong danh sách tag`, 10000).catch(() => null);
      if (addOpt) {
        const cb = addOpt.querySelector('input[type="checkbox"]') || (addOpt.closest('label, li, [role="option"]') || addOpt).querySelector('input[type="checkbox"]');
        Dom.click(cb || addOpt);
        Log.debug(`đã bấm vào lựa chọn tag: "${addOpt.textContent.trim().slice(0, 80)}"`);
      } else {
        Log.warn('Không thấy dòng Add "<tag>", thử bấm Enter');
        Dom.pressEnter(tagInput);
      }
      // Xác nhận: tag đã thành "chip" (có thể kèm dấu ×) hoặc checkbox của nó đã được tick.
      await Dom.waitFor(() => {
        const chip = Array.from(document.querySelectorAll('span, div, li, p')).find((el) => {
          if (!Dom.isVisible(el) || el.contains(tagInput) || el.children.length > 3) return false;
          const t = Core.normalize(el.textContent).replace(/[×✕x]\s*$/i, '').trim();
          return t === want;
        });
        const checked = Array.from(document.querySelectorAll('input[type="checkbox"]:checked')).some((cb) => {
          const box = cb.closest('label, li, [role="option"], div');
          return box && Core.normalize(box.textContent) === want;
        });
        return chip || checked;
      }, `tag "${job.tag}" đã được thêm vào Action`, 10000);
      Log.info(`Action: Add tags "${job.tag}"`);

      // v0.1.6: đóng hẳn danh sách tag (checkbox) trước khi Apply. v0.1.5 để nó mở,
      // nó đè lên popup Preview và che nút "Apply bulk update".
      await Steps.closeTagDropdown(tagInput, want);

      // --- Apply + Preview ---
      const applyTop = await Dom.waitFor(() => {
        const b = Dom.findButton(T.applyBulkButton);
        return b && !Dom.isDisabled(b) ? b : null;
      }, `nút "${T.applyBulkButton}" (đang bật)`);
      Dom.click(applyTop);
      await Dom.waitFor(() => Dom.findByText(T.previewTitle, { selector: 'h1, h2, h3, h4, p, span, div' }), 'popup Preview Bulk Update');
      await Dom.waitSettled(1500);

      if (Dom.findByText(T.noMatch, { exact: false, selector: 'p, span, div, h3, h4' })) {
        job.matched = 0;
        const discard = Dom.findButton(T.discardButton);
        if (discard) Dom.click(discard);
        Log.warn(`"${job.style}": Preview báo KHÔNG có sản phẩm nào có Product type = "${job.style}". Không Apply. Kiểm tra lại chữ ở cột Product Type.`);
        return 'skipped';
      }
      // Đếm số dòng mẫu: các ô cột Type có chữ đúng bằng Product Type.
      const sample = Array.from(document.querySelectorAll('td, span, div, p')).filter(
        (el) => Dom.isVisible(el) && el.children.length === 0 && Core.textMatches(el.textContent, job.style)
      ).length;
      job.matched = sample;
      Log.info(`"${job.style}": Preview có sản phẩm khớp (thấy ${sample} dòng mẫu)`);

      // Nút Apply trong popup = nút "Apply bulk update" khác với nút ở đầu trang.
      const modalApply = () =>
        Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(
          (el) => el !== applyTop && !applyTop.contains(el) && Dom.isVisible(el) && Core.textMatches(el.textContent, T.applyBulkButton)
        ).pop() || null;

      if (options.confirmApply) {
        Runner.setStatus(`Chờ anh/chị kiểm tra Preview và tự bấm "${T.applyBulkButton}"`);
        Log.info('Chế độ tự duyệt: chờ người dùng bấm Apply (hoặc Discard) trong Preview');
      } else {
        const btn = await Dom.waitFor(() => {
          const b = modalApply();
          return b && !Dom.isDisabled(b) ? b : null;
        }, `nút "${T.applyBulkButton}" trong Preview`);
        Dom.click(btn);
        Log.debug('đã bấm Apply trong Preview');
      }

      // Thành công = sang trang danh sách Bulk Update và/hoặc hiện "Your bulk update was created".
      // Người dùng bấm Discard (popup đóng mà vẫn ở trang tạo) = bỏ qua.
      let previewGoneAt = 0;
      const outcome = await Dom.waitFor(() => {
        if (Dom.findByText(T.bulkCreatedToast, { exact: false, selector: 'div, span, p' })) return 'done';
        if (SB.bulkListPathRe.test(location.pathname)) return 'done';
        const open = !!Dom.findByText(T.previewTitle, { selector: 'h1, h2, h3, h4, p, span, div' });
        if (open) previewGoneAt = 0;
        else if (!previewGoneAt) previewGoneAt = Date.now();
        else if (Date.now() - previewGoneAt > 3000) return 'discarded';
        return null;
      }, 'trang danh sách Bulk Update / thông báo "Your bulk update was created"', options.confirmApply ? CONFIG.timeout.userApply : CONFIG.timeout.applyDone);

      if (outcome === 'discarded') {
        Log.warn(`"${job.style}": Preview đã đóng mà không Apply (người dùng bấm Discard?). Size chart đã tạo nhưng CHƯA gắn tag.`);
        job.message = 'Chưa Apply Bulk update';
        return 'skipped';
      }
      Log.info(`"${job.style}": Bulk update đã được tạo ✔. ShopBase gắn tag ở nền, có thể mất vài phút.`);
      return 'done';
    },

    /** Đóng danh sách tag đang mở và chờ tới khi nó biến mất thật. */
    async closeTagDropdown(tagInput, want) {
      // Danh sách tag = khung tổ tiên gần nhất của checkbox tag vừa tick mà chứa >= 3 checkbox.
      const findList = () => {
        const cbs = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(Dom.isVisible);
        if (cbs.length < 3) return null;
        let el = cbs[0].parentElement;
        for (let i = 0; i < 8 && el; i++, el = el.parentElement) {
          if (el.querySelectorAll('input[type="checkbox"]').length >= 3 && !el.contains(tagInput)) return el;
          if (el.contains(tagInput)) break;
        }
        return cbs.length >= 3 ? cbs[0].closest('ul, [role="listbox"], div') : null;
      };
      const esc = (target) =>
        ['keydown', 'keyup'].forEach((type) =>
          target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: 'Escape', code: 'Escape', keyCode: 27, which: 27 }))
        );
      const neutral = Dom.findByText('Create an Update', { selector: 'h1, h2, h3, div, span' }) || document.querySelector('h1') || document.body;
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (attempt > 1 && !findList()) break;
        esc(tagInput);
        esc(document);
        tagInput.blur();
        Dom.click(neutral);
        await Timer.sleep(400);
        Log.debug(`đóng danh sách tag: lần ${attempt}`);
      }
      await Dom.waitFor(() => !findList(), 'danh sách tag (checkbox) đóng lại', 5000);
    },
  };

  // ===========================================================================
  // 6. RUNNER
  // ===========================================================================
  const TAB_ID = sessionStorage.getItem('konic.tabId') || Math.random().toString(36).slice(2);
  sessionStorage.setItem('konic.tabId', TAB_ID);

  const Runner = {
    active: false,
    selfNavigating: false,
    statusText: '',
    onChange: () => {},

    stopRequested() {
      const s = Store.getState();
      return !s || !s.running;
    },
    setStatus(t) {
      Runner.statusText = t;
      Runner.onChange();
    },

    /** Chống chạy trùng: chỉ tab đang giữ "nhịp tim" mới được chạy. */
    claim(state) {
      const now = Date.now();
      if (state.ownerTab && state.ownerTab !== TAB_ID && now - (state.heartbeat || 0) < CONFIG.timeout.heartbeat) return false;
      state.ownerTab = TAB_ID;
      state.heartbeat = now;
      Store.setState(state);
      return true;
    },

    start(items, options) {
      const state = {
        running: true,
        startedAt: Date.now(),
        current: 0,
        options,
        jobs: items.map((it) => ({ row: it.row, style: it.style, html: it.html, status: 'pending', step: 'find', mode: null, chartId: null, tag: null, matched: null, message: '' })),
      };
      Store.setState(state);
      Log.info(`=== Bắt đầu: ${state.jobs.length} size chart (v${CONFIG.version}, bộ đếm giờ: ${Timer.status()}) ===`);
      Runner.resume();
    },

    stop() {
      const s = Store.getState();
      if (s) {
        s.running = false;
        Store.setState(s);
      }
      Log.warn('Người dùng bấm Dừng');
      Runner.setStatus('Đã dừng');
    },

    /** Chạy tiếp từ dòng đang dở (dùng cho nút "Thử lại" và "Bỏ qua"). */
    continueFrom(skipCurrent) {
      const s = Store.getState();
      if (!s) return;
      const job = s.jobs[s.current];
      if (job) {
        if (skipCurrent) {
          job.status = 'skipped';
          job.message = job.message || 'Người dùng bỏ qua';
          s.current++;
        } else {
          job.status = 'pending';
          job.message = '';
          // Đã có size chart (biết chartId) thì làm lại từ bước đọc tag, để form Bulk Update được mở mới
          // (tránh thêm Action 2 lần). Chưa có thì làm lại từ đầu; bước find sẽ tự nhận ra nếu chart đã được tạo.
          job.step = job.chartId ? 'readTag' : 'find';
        }
      }
      s.running = true;
      s.ownerTab = TAB_ID;
      Store.setState(s);
      Runner.resume(true);
    },

    async resume(fromUser = false) {
      if (Runner.active) return;
      let state = Store.getState();
      if (!state || !state.running) return;
      if (!Runner.claim(state)) {
        Runner.setStatus('Tool đang chạy ở một tab khác. Chỉ mở 1 tab admin khi chạy.');
        return;
      }
      Runner.active = true;
      const beat = setInterval(() => {
        const s = Store.getState();
        if (s && s.ownerTab === TAB_ID) {
          s.heartbeat = Date.now();
          Store.setState(s);
        }
      }, 3000);

      try {
        while (true) {
          state = Store.getState();
          if (!state || !state.running) break;
          const job = state.jobs[state.current];
          if (!job) {
            Runner.finish(state);
            break;
          }
          job.status = 'running';
          Store.setState(state);
          Runner.setStatus(`${state.current + 1}/${state.jobs.length} · ${job.style} · bước: ${job.step}`);

          let next;
          try {
            Log.info(`Bước "${job.step}" bắt đầu (trang ${location.pathname})`);
            const limit = CONFIG.timeout.stepMax + (state.options && state.options.confirmApply ? CONFIG.timeout.userApply : 0);
            let watchdog;
            next = await Promise.race([
              Steps[job.step](job, state.options || {}),
              new Promise((_, rej) => {
                watchdog = setTimeout(() => rej(new StepError(`Bước "${job.step}" chạy quá ${Math.round(limit / 60000)} phút`)), limit);
              }),
            ]).finally(() => clearTimeout(watchdog));
            Log.debug(`bước "${job.step}" xong → ${next}`);
          } catch (e) {
            if (e instanceof StopRequested) break;
            job.status = 'error';
            job.message = e.message;
            state.running = false;
            Store.setState(state);
            job.fatal = e instanceof FatalError;
            Store.setState(state);
            Log.error(`"${job.style}" lỗi ở bước ${job.step}: ${e.message}`);
            Runner.setStatus(
              job.fatal
                ? `ĐÃ DỪNG: ${e.message}`
                : `Lỗi ở dòng ${job.row} (${job.style}). Xem log, rồi bấm "Thử lại" hoặc "Bỏ qua".`
            );
            break;
          }

          // Đọc lại state (có thể người dùng vừa bấm Dừng), rồi ghi kết quả bước.
          const fresh = Store.getState();
          const fjob = fresh.jobs[fresh.current];
          Object.assign(fjob, { mode: job.mode, chartId: job.chartId, tag: job.tag, matched: job.matched });
          if (next === 'done' || next === 'skipped') {
            fjob.status = next;
            fjob.step = 'done';
            if (next === 'skipped') fjob.message = 'Không có sản phẩm khớp Product type';
            fresh.current++;
          } else {
            fjob.step = next;
          }
          Store.setState(fresh);
        }
      } finally {
        clearInterval(beat);
        Runner.active = false;
        Runner.onChange();
      }
    },

    finish(state) {
      state.running = false;
      state.finishedAt = Date.now();
      Store.setState(state);
      const c = Core.summarize(state.jobs);
      Log.info(`=== Xong: ${c.done} thành công, ${c.skipped} bỏ qua, ${c.error} lỗi ===`);
      Runner.setStatus(`Xong: ${c.done} thành công, ${c.skipped} bỏ qua, ${c.error} lỗi`);
      if (!Nav.onList()) Nav.go(SB.listPath);
    },
  };

  // Cảnh báo khi khách đóng tab lúc đang chạy (trừ khi chính tool chuyển trang).
  window.addEventListener('beforeunload', (e) => {
    const s = Store.getState();
    if (s && s.running && s.ownerTab === TAB_ID && !Runner.selfNavigating) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ===========================================================================
  // 7. PANEL (giao diện)
  // ===========================================================================
  const Panel = {
    host: null,
    root: null,
    items: [],
    selected: new Set(),
    loadError: '',
    open: false,

    mount() {
      Panel.host = document.createElement('div');
      Panel.host.id = 'konic-sizechart-host';
      document.body.appendChild(Panel.host);
      // Shadow DOM: CSS của ShopBase không làm vỡ panel và ngược lại.
      Panel.root = Panel.host.attachShadow({ mode: 'open' });
      Runner.onChange = () => Panel.render();
      Log.listeners.push(() => Panel.open && Panel.renderLog());
      const s = Store.getState();
      Panel.open = !!(s && s.running);
      Panel.render();
      // ShopBase là SPA: URL đổi mà trang không tải lại, nên kiểm tra định kỳ để hiện/ẩn nút.
      let lastPath = location.pathname;
      setInterval(() => {
        if (location.pathname !== lastPath) {
          lastPath = location.pathname;
          Panel.render();
        }
      }, 1000);
    },

    shouldShowLauncher() {
      const s = Store.getState();
      return location.pathname.startsWith(SB.listPath) || (s && s.running);
    },

    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    async loadSheet() {
      const url = Store.get(CONFIG.storageKeys.sheetUrl, '');
      const csv = Core.toCsvUrl(url);
      if (csv.error) {
        Panel.loadError = csv.error;
        return Panel.render();
      }
      Panel.loadError = '';
      Panel.items = [];
      Panel.render('Đang tải Sheet...');
      GM_xmlhttpRequest({
        method: 'GET',
        url: csv.url,
        timeout: 30000,
        onload: (res) => {
          const body = res.responseText || '';
          if (res.status !== 200 || /^\s*<(!doctype|html)/i.test(body)) {
            Panel.loadError = `Không đọc được Sheet (mã ${res.status}). Kiểm tra Sheet đã chia sẻ "Anyone with the link can view" chưa.`;
            Log.error(Panel.loadError);
            return Panel.render();
          }
          const mapped = Core.mapSheet(Core.parseCSV(body));
          if (mapped.error) {
            Panel.loadError = mapped.error;
            Log.error(mapped.error);
            return Panel.render();
          }
          Panel.items = mapped.items;
          Panel.selected = new Set(mapped.items.filter((i) => i.valid).map((i) => i.row));
          const bad = mapped.items.filter((i) => !i.valid);
          Log.info(`Đọc Sheet: ${mapped.items.length} dòng, ${bad.length} dòng không chạy được`);
          bad.forEach((i) => Log.warn(`Dòng ${i.row} "${i.style}": ${i.reason}`));
          Panel.render();
        },
        onerror: () => {
          Panel.loadError = 'Lỗi mạng khi tải Sheet.';
          Panel.render();
        },
        ontimeout: () => {
          Panel.loadError = 'Tải Sheet quá 30 giây.';
          Panel.render();
        },
      });
    },

    render(loadingText) {
      if (!Panel.root) return;
      const state = Store.getState();
      const running = !!(state && state.running);
      const sheetUrl = Store.get(CONFIG.storageKeys.sheetUrl, '');
      const options = Store.get(CONFIG.storageKeys.options, { confirmApply: false });
      const css = `
        :host { all: initial; }
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .launcher { position: fixed; right: 24px; bottom: 90px; z-index: 2147483000; background: #1a73e8; color: #fff; border: 0; border-radius: 8px; padding: 10px 14px; font-size: 14px; font-weight: 600; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.25); }
        .panel { position: fixed; right: 24px; bottom: 24px; width: 420px; max-height: 80vh; z-index: 2147483001; background: #fff; color: #202124; border: 1px solid #dadce0; border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.25); display: flex; flex-direction: column; font-size: 13px; }
        .hd { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid #eee; font-weight: 700; font-size: 14px; }
        .hd button { background: none; border: 0; font-size: 18px; cursor: pointer; color: #5f6368; }
        .bd { padding: 10px 14px; overflow: auto; }
        .row { display: flex; gap: 6px; margin: 6px 0; align-items: center; }
        input[type=text] { flex: 1; padding: 6px 8px; border: 1px solid #dadce0; border-radius: 6px; font-size: 13px; }
        .btn { padding: 6px 10px; border-radius: 6px; border: 1px solid #dadce0; background: #fff; cursor: pointer; font-size: 13px; }
        .btn.primary { background: #1a73e8; color: #fff; border-color: #1a73e8; }
        .btn.danger { background: #d93025; color: #fff; border-color: #d93025; }
        .btn:disabled { opacity: .5; cursor: default; }
        .list { border: 1px solid #eee; border-radius: 6px; max-height: 220px; overflow: auto; }
        .item { display: flex; gap: 8px; padding: 6px 8px; border-bottom: 1px solid #f1f3f4; align-items: flex-start; }
        .item:last-child { border-bottom: 0; }
        .item .meta { color: #5f6368; font-size: 12px; }
        .item.bad { color: #9aa0a6; }
        .badge { font-size: 11px; padding: 1px 6px; border-radius: 10px; background: #f1f3f4; margin-left: auto; white-space: nowrap; }
        .b-done { background: #e6f4ea; color: #137333; } .b-error { background: #fce8e6; color: #c5221f; } .b-skipped { background: #fef7e0; color: #b06000; } .b-running { background: #e8f0fe; color: #1967d2; }
        .err { color: #c5221f; margin: 6px 0; }
        .status { background: #f8f9fa; border-radius: 6px; padding: 8px; margin: 8px 0; }
        .log { background: #202124; color: #e8eaed; font-family: ui-monospace, Menlo, monospace; font-size: 11px; border-radius: 6px; padding: 6px 8px; max-height: 160px; overflow: auto; white-space: pre-wrap; }
        .log .warn { color: #fdd663; } .log .error { color: #f28b82; } .log .debug { color: #9aa0a6; }
        .hint { color: #5f6368; font-size: 12px; }
      `;

      if (!Panel.open) {
        Panel.root.innerHTML = `<style>${css}</style>${Panel.shouldShowLauncher() ? '<button class="launcher" id="open">⚡ Tạo size chart</button>' : ''}`;
        const o = Panel.root.getElementById('open');
        if (o) o.onclick = () => {
          Panel.open = true;
          Panel.render();
          if (Store.get(CONFIG.storageKeys.sheetUrl, '') && !Panel.items.length && !running) Panel.loadSheet();
        };
        return;
      }

      const e = Panel.esc;
      let body = '';
      // Ô link Sheet (lần đầu bắt buộc, sau đó có thể đổi)
      body += `<div class="row"><input type="text" id="sheet" placeholder="Dán link Google Sheet nguồn" value="${e(sheetUrl)}" ${running ? 'disabled' : ''}><button class="btn" id="saveSheet" ${running ? 'disabled' : ''}>${sheetUrl ? 'Tải lại' : 'Lưu'}</button></div>`;
      if (!sheetUrl) body += `<div class="hint">Lần đầu dùng: dán link Google Sheet. Sheet cần chia sẻ "Anyone with the link can view".</div>`;
      if (Panel.loadError) body += `<div class="err">${e(Panel.loadError)}</div>`;
      if (loadingText) body += `<div class="hint">${e(loadingText)}</div>`;

      if (running || (state && state.jobs && !Panel.items.length)) {
        // Đang chạy hoặc vừa chạy: hiện tiến trình
        body += `<div class="status">${e(Runner.statusText || (running ? 'Đang chạy...' : ''))}</div>`;
        body += `<div class="list">${(state.jobs || [])
          .map((j, i) => `<div class="item"><div><div>${e(j.style)}</div><div class="meta">Dòng ${j.row}${j.tag ? ' · ' + e(j.tag) : ''}${j.message ? ' · ' + e(j.message) : ''}</div></div><span class="badge b-${j.status}">${Panel.statusLabel(j, i === state.current && running)}</span></div>`)
          .join('')}</div>`;
        const cur = state.jobs && state.jobs[state.current];
        const errored = cur && cur.status === 'error' && !cur.fatal;
        body += `<div class="row">`;
        if (running) body += `<button class="btn danger" id="stop">Dừng</button>`;
        if (!running && errored) body += `<button class="btn primary" id="retry">Thử lại dòng này</button><button class="btn" id="skip">Bỏ qua, chạy tiếp</button>`;
        if (!running) body += `<button class="btn" id="newRun">Lượt mới</button>`;
        body += `</div>`;
      } else if (Panel.items.length) {
        const valid = Panel.items.filter((i) => i.valid);
        body += `<div class="row"><label><input type="checkbox" id="all" ${Panel.selected.size === valid.length && valid.length ? 'checked' : ''}> Chọn tất cả (${Panel.selected.size}/${valid.length})</label></div>`;
        body += `<div class="list">${Panel.items
          .map((it) => `<label class="item ${it.valid ? '' : 'bad'}"><input type="checkbox" data-row="${it.row}" ${it.valid ? '' : 'disabled'} ${Panel.selected.has(it.row) ? 'checked' : ''}><div><div>${e(it.style || '(trống)')}</div><div class="meta">Dòng ${it.row}${it.valid ? ' · HTML ' + Math.round(it.html.length / 1024 * 10) / 10 + ' KB' : ' · ' + e(it.reason)}</div></div></label>`)
          .join('')}</div>`;
        body += `<div class="row"><label><input type="checkbox" id="confirmApply" ${options.confirmApply ? 'checked' : ''}> Dừng ở Preview để tôi tự bấm Apply</label></div>`;
        body += `<div class="row"><button class="btn primary" id="run" ${Panel.selected.size ? '' : 'disabled'}>Chạy ${Panel.selected.size} size chart</button></div>`;
        body += `<div class="hint">Trong lúc chạy: có thể chuyển sang tab khác, nhưng không đóng tab này và không thu nhỏ cửa sổ.</div>`;
      }

      body += `<div class="row" style="justify-content:space-between"><b>Log</b><span><button class="btn" id="dl">Tải log</button> <button class="btn" id="clr" ${running ? 'disabled' : ''}>Xóa</button></span></div><div class="log" id="log"></div>`;

      Panel.root.innerHTML = `<style>${css}</style><div class="panel"><div class="hd"><span>⚡ Konic Size Chart <span class="hint">v${CONFIG.version}</span></span><button id="close" title="Thu gọn">–</button></div><div class="bd">${body}</div></div>`;
      Panel.bind();
      Panel.renderLog();
    },

    statusLabel(j, isCurrent) {
      if (j.status === 'done') return 'Xong';
      if (j.status === 'skipped') return 'Bỏ qua';
      if (j.status === 'error') return 'Lỗi';
      if (j.status === 'running' || isCurrent) return 'Đang chạy: ' + j.step;
      return 'Chờ';
    },

    renderLog() {
      const el = Panel.root && Panel.root.getElementById('log');
      if (!el) return;
      const logs = Log.all().slice(-80);
      el.innerHTML = logs.map((l) => `<div class="${l.level}">${Panel.esc(Core.formatLogLine(l))}</div>`).join('');
      el.scrollTop = el.scrollHeight;
    },

    bind() {
      const $ = (id) => Panel.root.getElementById(id);
      $('close').onclick = () => {
        Panel.open = false;
        Panel.render();
      };
      if ($('saveSheet'))
        $('saveSheet').onclick = () => {
          Store.set(CONFIG.storageKeys.sheetUrl, $('sheet').value.trim());
          Panel.loadSheet();
        };
      if ($('all'))
        $('all').onchange = (ev) => {
          Panel.selected = ev.target.checked ? new Set(Panel.items.filter((i) => i.valid).map((i) => i.row)) : new Set();
          Panel.render();
        };
      Panel.root.querySelectorAll('input[data-row]').forEach((cb) => {
        cb.onchange = () => {
          const r = Number(cb.dataset.row);
          cb.checked ? Panel.selected.add(r) : Panel.selected.delete(r);
          Panel.render();
        };
      });
      if ($('confirmApply'))
        $('confirmApply').onchange = (ev) => Store.set(CONFIG.storageKeys.options, { confirmApply: ev.target.checked });
      if ($('run'))
        $('run').onclick = () => {
          const chosen = Panel.items.filter((i) => i.valid && Panel.selected.has(i.row));
          Runner.start(chosen, Store.get(CONFIG.storageKeys.options, { confirmApply: false }));
          Panel.render();
        };
      if ($('stop')) $('stop').onclick = () => Runner.stop();
      if ($('retry')) $('retry').onclick = () => Runner.continueFrom(false);
      if ($('skip')) $('skip').onclick = () => Runner.continueFrom(true);
      if ($('newRun'))
        $('newRun').onclick = () => {
          Store.del(CONFIG.storageKeys.state);
          Runner.statusText = '';
          Panel.loadSheet();
        };
      $('dl').onclick = () => Log.download();
      if ($('clr'))
        $('clr').onclick = () => {
          Log.clear();
          Panel.renderLog();
        };
    },
  };

  // ===========================================================================
  // KHỞI ĐỘNG
  // ===========================================================================
  Panel.mount();
  const st = Store.getState();
  if (st && st.running) {
    Log.info(`Trang tải lại, chạy tiếp dòng ${st.current + 1}/${st.jobs.length}`);
    Runner.resume();
  }
})();
