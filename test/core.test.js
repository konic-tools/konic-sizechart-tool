// Chạy: npm test  (hoặc node --test)
// Chỉ test phần logic thuần (Core). Phần bấm trên ShopBase phải thử tay trên trình duyệt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Core } = require('../konic-sizechart.user.js');

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.csv'), 'utf8');

test('parseCSV: ô có ngoặc kép, dấu phẩy, xuống dòng', () => {
  const rows = Core.parseCSV('a,b\r\n"x, y","dòng 1\ndòng 2"\n"có ""ngoặc""",z');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['x, y', 'dòng 1\ndòng 2'],
    ['có "ngoặc"', 'z'],
  ]);
});

test('parseCSV: bỏ BOM, không tạo dòng thừa ở cuối', () => {
  assert.deepEqual(Core.parseCSV('﻿a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('toCsvUrl: link /edit có gid', () => {
  const r = Core.toCsvUrl('https://docs.google.com/spreadsheets/d/1AbC_d-9/edit#gid=123456');
  assert.equal(r.url, 'https://docs.google.com/spreadsheets/d/1AbC_d-9/export?format=csv&gid=123456');
});

test('toCsvUrl: link không có gid thì lấy tab đầu', () => {
  const r = Core.toCsvUrl('https://docs.google.com/spreadsheets/d/1AbC/edit?usp=sharing');
  assert.equal(r.gid, '0');
});

test('toCsvUrl: link sai trả lỗi', () => {
  assert.ok(Core.toCsvUrl('https://example.com/abc').error);
  assert.ok(Core.toCsvUrl('').error);
});

test('mapSheet: đọc đúng cấu trúc Sheet mẫu (cột A Product Type, cột E HTML)', () => {
  const { items, error } = Core.mapSheet(Core.parseCSV(fixture));
  assert.equal(error, undefined);
  const byStyle = Object.fromEntries(items.map((i) => [i.style, i]));
  assert.equal(byStyle['Women V-Neck T-Shirt'].valid, true);
  assert.equal(byStyle['Women V-Neck T-Shirt'].row, 2);
  assert.match(byStyle['Women V-Neck T-Shirt'].html, /<table/);
  assert.equal(byStyle['T shirt'].valid, false);
  assert.equal(byStyle['T shirt'].reason, 'Thiếu HTML');
  assert.equal(byStyle['Polo Shirt'].valid, true);
});

test('mapSheet: giữ nguyên chữ Product Type, chỉ bỏ khoảng trắng 2 đầu', () => {
  const { items } = Core.mapSheet([['Product Type', 'HTML'], ['  Hoodie  ', '<p>x</p>']]);
  assert.equal(items[0].style, 'Hoodie');
});

test('mapSheet: báo trùng Product Type', () => {
  const { items } = Core.mapSheet([['Product Type', 'HTML'], ['Hoodie', '<p>1</p>'], ['hoodie', '<p>2</p>']]);
  assert.equal(items[0].valid, true);
  assert.equal(items[1].valid, false);
  assert.match(items[1].reason, /Trùng/);
});

test('mapSheet: HTML không có thẻ thì không cho chạy', () => {
  const { items } = Core.mapSheet([['Product Type', 'HTML'], ['Hoodie', 'chỉ là chữ']]);
  assert.equal(items[0].valid, false);
});

test('mapSheet: Product Type quá 255 ký tự', () => {
  const { items } = Core.mapSheet([['Product Type', 'HTML'], ['x'.repeat(256), '<p>1</p>']]);
  assert.equal(items[0].valid, false);
});

test('mapSheet: tiêu đề không nằm ở dòng 1 vẫn tìm được', () => {
  const { items, header } = Core.mapSheet([['Ghi chú'], [], ['product type', 'x', 'html'], ['Hoodie', '', '<p>1</p>']]);
  assert.equal(header.headerRow, 2);
  assert.equal(items[0].row, 4);
});

test('mapSheet: thiếu cột thì báo lỗi rõ', () => {
  const r = Core.mapSheet([['Tên', 'Nội dung'], ['a', 'b']]);
  assert.ok(r.error);
  assert.deepEqual(r.items, []);
});

test('pickChartTag: lấy tag ShopBase sinh ra, giữ nguyên chữ', () => {
  assert.equal(
    Core.pickChartTag(['Women V-Neck T-Shirt', '', 'sc-10669707-Women V-Neck T-Shirt-133727']),
    'sc-10669707-Women V-Neck T-Shirt-133727'
  );
  assert.equal(Core.pickChartTag(['abc']), null);
});

test('chartIdFromPath', () => {
  assert.equal(Core.chartIdFromPath('/admin/size-chart/edit/133727'), '133727');
  assert.equal(Core.chartIdFromPath('/admin/size-chart/add'), null);
});

test('textMatches: bỏ khoảng trắng thừa, không phân biệt hoa thường', () => {
  assert.ok(Core.textMatches('  Create   Size Chart ', 'create size chart'));
  assert.ok(!Core.textMatches('Create Size Chart now', 'Create Size Chart'));
  assert.ok(Core.textMatches('Create Size Chart now', 'Create Size Chart', false));
});

test('summarize', () => {
  const c = Core.summarize([{ status: 'done' }, { status: 'skipped' }, { status: 'error' }, { status: 'pending' }, { status: 'done' }]);
  assert.deepEqual(c, { done: 2, skipped: 1, error: 1, pending: 1 });
});

test('cleanHtml: bỏ ngoặc kép bọc ngoài và đổi "" thành " (lỗi khi copy ô Google Sheet)', () => {
  const raw = '"<h3 style=""text-align:center"">Hi</h3>\n<table border=""1""></table>"';
  assert.equal(Core.cleanHtml(raw), '<h3 style="text-align:center">Hi</h3>\n<table border="1"></table>');
});

test('cleanHtml: HTML sạch thì giữ nguyên', () => {
  const ok = '<h3 style="text-align:center">Hi</h3><table border="1"></table>';
  assert.equal(Core.cleanHtml('  ' + ok + '\n'), ok);
});

test('cleanHtml: HTML thật từ CSV của Sheet mẫu không còn "" sau khi đọc', () => {
  const { items } = Core.mapSheet(Core.parseCSV(fixture));
  for (const it of items.filter((i) => i.valid)) {
    assert.ok(!Core.cleanHtml(it.html).includes('""'));
    assert.ok(!Core.cleanHtml(it.html).startsWith('"'));
  }
});

test('cleanHtml: đổi xuống dòng \\r\\n thành \\n (textarea cũng tự đổi như vậy)', () => {
  assert.equal(Core.cleanHtml('<h3>a</h3>\r\n<table>\r\n</table>'), '<h3>a</h3>\n<table>\n</table>');
});
