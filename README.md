# Konic Size Chart Tool

Userscript cho Tampermonkey. Bấm 1 lần trong admin ShopBase để tool **tạo mới size chart từ Google Sheet**, rồi **gắn tag size chart cho sản phẩm bằng Bulk Update**. Tool làm đúng các thao tác mà người dùng vẫn làm tay.

- Không gọi API, không dùng AI. Tool chỉ bấm và điền trên giao diện admin, bằng phiên đăng nhập sẵn có của người dùng.
- Không cần mật khẩu, không cần API key. Dữ liệu không đi đâu ngoài Google Sheet và ShopBase.
- Tool tự cập nhật: khi code trên GitHub đổi phiên bản, Tampermonkey của người dùng tự tải bản mới.

---

## 1. Tool làm gì (cho mỗi dòng trong Sheet)

| Bước | Thao tác trên ShopBase | Ghi chú |
|---|---|---|
| 1. Tạo | Vào **Products > Size Charts**, bấm **Create Size Chart** | Chỉ tạo mới, không cập nhật size chart cũ |
| 2. Điền | Style = *Product Type*, Description = *HTML*, bấm **Save** | ShopBase báo lỗi (ví dụ trùng tên) thì tool **dừng hẳn** và ghi lỗi |
| 3. Đọc tag | Ở trang sửa, đọc tag mà ShopBase vừa sinh (dạng `sc-…-<Style>-<id>`) | Luôn dùng tag thật, không dùng tag gõ tay |
| 4. Bulk Update | **Assign to products** → Filter *Product type* *is equal to* \<Product Type\> → Action *Add tags* \<tag\> → **Apply bulk update** → xem Preview → Apply | Preview báo 0 sản phẩm thì **không Apply**, ghi cảnh báo |

Sau mỗi bước, tool lưu tiến trình. Lỡ trang tải lại hoặc đóng tab thì mở lại admin, tool chạy tiếp đúng chỗ dở.

---

## 2. Chuẩn bị Google Sheet

Sheet cần có 2 cột (tên cột không phân biệt hoa thường, đặt trong 5 dòng đầu):

| Product Type | … các cột khác (tool bỏ qua) … | HTML |
|---|---|---|
| Women V-Neck T-Shirt | | `<h3>…</h3><table>…</table>` |
| Hoodie | | `<h3>…</h3><table>…</table>` |

- **Product Type** phải viết **giống hệt** Product type của sản phẩm trong shop, vì Bulk Update lọc theo "is equal to". Tool chỉ tự bỏ khoảng trắng thừa ở hai đầu.
- **HTML**: lấy bằng cách mở nút Source code `</>` trong trình soạn thảo của ShopBase.
- Dòng thiếu HTML, trùng Product Type, hoặc HTML không có thẻ sẽ hiện màu xám với lý do và không chọn được.
- **Chia sẻ Sheet**: Share → General access → **Anyone with the link** → **Viewer**.
  Lưu ý: ai có link cũng xem được Sheet này, nên đừng để thông tin nhạy cảm trong đó.
- Sheet có nhiều tab thì copy link **khi đang mở đúng tab** (link có `#gid=...`).

---

## 3. Cài đặt (máy mới, chưa có gì)

Làm trên **Google Chrome** (Edge, Brave cũng được).

1. **Cài Tampermonkey**: mở [Chrome Web Store: Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo), bấm **Add to Chrome**.
2. **Cho phép userscript chạy** (Chrome bắt buộc bước này):
   - Mở `chrome://extensions`.
   - Bấm **Details** ở Tampermonkey, bật **Allow User Scripts**.
   - Nếu không thấy nút đó (Chrome bản cũ): bật **Developer mode** ở góc trên bên phải trang `chrome://extensions`.
3. **Cài script**: mở link sau, Tampermonkey sẽ hiện trang cài đặt, bấm **Install**:
   https://raw.githubusercontent.com/konic-tools/konic-sizechart-tool/main/konic-sizechart.user.js
4. Đăng nhập admin ShopBase như bình thường.

> Link ở bước 3 chỉ mở được khi repo để **public**.

---

## 4. Sử dụng

1. Vào **Products > Size Charts**. Góc dưới bên phải có nút **⚡ Tạo size chart**.
2. **Lần đầu**: dán link Google Sheet, bấm **Lưu**. Lần sau tool tự nhớ link (bấm **Tải lại** khi Sheet có thay đổi).
3. Chọn các size chart cần tạo (mặc định đã chọn tất cả dòng hợp lệ).
4. Muốn tự kiểm tra trước khi gắn tag: tick **"Dừng ở Preview để tôi tự bấm Apply"**.
5. Bấm **Chạy**. Panel hiện tiến trình từng dòng, kèm log.

**Trong lúc chạy**
- ✅ Chuyển sang tab khác được.
- ❌ Đừng đóng tab admin, đừng thu nhỏ cửa sổ, đừng mở thêm tab admin khác để chạy cùng lúc.
- Nếu Chrome có **Memory Saver** (Settings → Performance), thêm `onshopbase.com` vào danh sách "Always keep these sites active".

**Lỗi trùng tên / ShopBase không cho tạo**: tool dừng hẳn. Kiểm tra lại danh sách size chart rồi bấm **Lượt mới**.

**Lỗi khác**: tool dừng lại, ghi rõ dòng nào lỗi ở bước nào. Có hai nút:
- **Thử lại dòng này**: chạy lại dòng đó. Nếu size chart đã được tạo ở lần trước, tool làm tiếp từ bước Bulk Update.
- **Bỏ qua, chạy tiếp**: chuyển sang dòng sau.

Bấm **Tải log** để lưu file log gửi cho người hỗ trợ.

---

## 5. Lỗi thường gặp

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Không thấy nút ⚡ | Chưa bật Allow User Scripts, hoặc script đang tắt trong Tampermonkey | Làm lại bước 3.2, kiểm tra biểu tượng Tampermonkey |
| "Không đọc được Sheet (mã 401/403)" | Sheet chưa chia sẻ bằng link | Share → Anyone with the link → Viewer |
| "Không thấy cột tiêu đề" | Thiếu cột *Product Type* hoặc *HTML* | Đổi tên cột cho đúng |
| Preview báo 0 sản phẩm, dòng bị "Bỏ qua" | Product Type trong Sheet khác Product type thật (hoa thường, gạch ngang, khoảng trắng) | Sửa chữ trong Sheet cho giống hệt, chạy lại dòng đó |
| "Hết 30 giây mà không thấy: …" | Mạng chậm, hoặc ShopBase đổi giao diện | Thử lại. Nếu lặp lại ở cùng bước, gửi log cho người bảo trì |
| "Tool đang chạy ở một tab khác" | Đang mở 2 tab admin | Đóng bớt tab, đợi khoảng 15 giây rồi mở lại |

---

## 6. Bảo trì (cho người phát triển)

### Cấu trúc
```
konic-sizechart.user.js   # toàn bộ script (1 file để Tampermonkey cài thẳng)
test/core.test.js         # test phần logic thuần
test/fixtures/sample.csv  # Sheet mẫu đã rút gọn
```

Trong file script, các phần được sắp theo thứ tự: `CONFIG` → `Core` (hàm thuần) → `Store/Log` → `Dom` → `Steps` → `Runner` → `Panel`.

### Khi ShopBase đổi giao diện
Đây là lý do số 1 khiến tool hỏng. Mở log xem bước nào báo "không thấy: …", rồi sửa trong `CONFIG.shopbase`:
- `text`: chữ trên nút hoặc tiêu đề (ví dụ `Create Size Chart`, `Apply bulk update`).
- `placeholder`: chữ mờ trong ô nhập (ví dụ `Size chart style`, `track-id`).
- `listPath`, `addPath`, `editPathRe`, `bulkPathRe`: đường dẫn trang.

Chỉ khi cách trang hoạt động thay đổi hẳn (ví dụ đổi trình soạn thảo) mới cần sửa `Steps`.

### Về @namespace
Tampermonkey nhận diện script theo `@name` + `@namespace`. Từ v0.1.9, `@namespace` là `https://github.com/konic-tools/konic-sizechart-tool`. **Không đổi giá trị này nữa**: đổi thì máy khách sẽ coi là script mới và cài thành 2 bản song song.

### Phát hành bản mới
1. Sửa code, chạy `npm test`.
2. **Tăng `@version`** ở đầu file, đồng thời sửa `CONFIG.version` cho giống. Tampermonkey **chỉ cập nhật khi số version tăng**.
3. Ghi vào `CHANGELOG.md`, commit, push lên nhánh `main`.
4. Tampermonkey của người dùng tự kiểm tra bản mới (mặc định mỗi ngày một lần). Muốn có ngay: biểu tượng Tampermonkey → Dashboard → chọn script → **Check for updates**.

### Test
```
npm test
```
Test chỉ bao phần logic thuần: đọc CSV, đọc link Sheet, kiểm tra dữ liệu, đọc tag. Phần bấm trên ShopBase phải thử tay trên một shop thật, nên thử trước với 1 size chart sau mỗi lần sửa `Steps` hoặc `CONFIG`.

---

## 7. Bảo mật

- Script không lưu và không gửi mật khẩu, cookie hay token đi đâu. Nó chỉ chạy trên `*.onshopbase.com/admin/*` và chỉ tải dữ liệu từ `docs.google.com` (khai báo ở `@connect`).
- Link Sheet, tiến trình và log được lưu trong bộ nhớ Tampermonkey trên máy người dùng.
- Repo public nên ai cũng đọc được code. **Không bao giờ** commit link Sheet của khách, dữ liệu khách hay token vào repo.
- Tampermonkey tự cập nhật code từ repo, nên ai có quyền push vào `main` là có quyền chạy code trong admin của khách. Hãy bật xác thực 2 lớp (2FA) cho tài khoản GitHub và giới hạn người có quyền push.
