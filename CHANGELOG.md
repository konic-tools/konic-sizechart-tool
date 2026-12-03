# Changelog

## 0.1.9 (2026-12-03)
- Đổi `@namespace` sang `konic-tools`; repo không còn chỗ nào nhắc tài khoản cũ.
  Máy đã cài bản ≤ 0.1.8 cần xóa script cũ trong Tampermonkey rồi cài lại từ link mới (nếu không sẽ thành 2 script song song).

## 0.1.8 (2026-12-03)
- Repo chuyển sang tổ chức `konic-tools`. `@updateURL`/`@downloadURL` trỏ về địa chỉ mới, thêm `@homepageURL`.
  Máy đã cài bản cũ sẽ nhận bản này qua địa chỉ cũ (GitHub tự chuyển hướng), từ đó về sau cập nhật từ địa chỉ mới.

## 0.1.7 (2026-12-03)
- Sửa: báo nhầm "Dán HTML vào popup Source Code không thành công" với HTML có xuống dòng kiểu Windows (\r\n).
  Ô textarea tự đổi \r\n thành \n nên so sánh chính xác từng ký tự luôn sai. Giờ HTML được chuẩn hóa \n
  trước khi dán, và kiểm tra theo nội dung (bỏ qua khác biệt khoảng trắng).

## 0.1.6 (2026-12-03)
- Sửa: danh sách tag (checkbox) còn mở và đè lên popup Preview, che nút "Apply bulk update".
  Giờ tool bấm Escape, bỏ focus, bấm ra ngoài, và chờ danh sách đóng hẳn rồi mới Apply.
- Bấm đúng nút "Apply bulk update" trong popup Preview (không nhầm với nút ở đầu trang).
- Xác nhận thành công khi sang trang danh sách Bulk Update hoặc thấy "Your bulk update was created".
  Ở chế độ tự duyệt, nếu người dùng bấm Discard thì ghi "chưa gắn tag" và chuyển sang dòng sau.
- Đếm đúng số sản phẩm mẫu trong Preview.

## 0.1.5 (2026-12-03)
- Sửa: Description bị trống (#133732). Giờ tool làm đúng thao tác tay: bấm nút `</>` Source code,
  dán HTML vào popup, bấm Save trong popup.
- Trước khi bấm Save trang, tool kiểm tra ô Description đã có nội dung; trống thì báo lỗi và không Save.
- Làm sạch HTML: bỏ dấu " thừa ở đầu/cuối và đổi "" thành " (lỗi khi copy ô Google Sheet có xuống dòng).

## 0.1.4 (2026-12-03)
- Đổi phạm vi: **chỉ tạo mới**, bỏ hẳn nhánh cập nhật và bỏ bước tìm trong danh sách (chậm).
- Sau khi Save: nếu ShopBase báo lỗi (ví dụ trùng tên) hoặc không chuyển sang trang sửa,
  tool ghi lỗi "đã có size chart tên này / không tạo được" và **dừng hẳn** (không có nút Bỏ qua).

## 0.1.3 (2026-12-03)
- Sửa: sau khi chọn "Add tags", bấm nút **Add** trong popup Add action thì khung ADD TAGS mới hiện (v0.1.2 kẹt ở đây).
- Sửa: tạo trùng size chart. Chữ "You have no size chart yet" hiện cả lúc danh sách đang tải, nên không dựa vào nó nữa.
  Giờ luôn đợi danh sách tải xong, tìm bằng ô search, rồi mới quyết định tạo mới hay cập nhật.
- Cảnh báo khi có nhiều size chart cùng Style.

## 0.1.2 (2026-12-03)
- Sửa bước Bulk Update kẹt ở "chờ khung Filter products": không tìm theo tiêu đề nữa, mà neo vào ô "Value"
  và dropdown đang hiện "Product tag" của dòng điều kiện.
- Filter: đổi "Product tag" → "Product type", giữ "is equal to", điền Product Type của dòng Sheet.
- Action: Add action → mở "Select an action" → gõ "tag" → chọn "Add tags" → gõ tag vừa tạo
  → bấm dòng `Add "<tag>"` (hoặc tick tag nếu đã có) → xác nhận tag đã được thêm.
- Log chi tiết hơn ở từng thao tác trong Bulk Update.

## 0.1.1 (2026-12-03)
- Sửa lỗi tool đứng im ở bước "find" ngay sau khi bấm Chạy. Nguyên nhân: ShopBase chặn Web Worker
  mà không báo lỗi, nên bộ đếm giờ chờ mãi. Giờ bộ đếm giờ luôn có setTimeout thường chạy song song.
- Mọi lệnh chờ đều có hẹn giờ hết hạn độc lập, và mỗi bước có giới hạn 4 phút. Quá hạn thì báo lỗi rõ, không đứng im.
- Log chi tiết hơn: bắt đầu/kết thúc từng bước, đang chờ phần tử nào, danh sách trống hay không.

## 0.1.0 (2026-12-03)
- Bản đầu tiên.
- Panel trong trang Size Charts: nhập link Google Sheet, chọn nhiều size chart, chạy, xem tiến trình, tải log.
- Tự động: tìm size chart theo Style → tạo mới hoặc cập nhật HTML → đọc tag thật → Bulk Update (Product type is equal to, Add tags) → Apply.
- Bỏ qua và cảnh báo khi Preview báo 0 sản phẩm.
- Lưu tiến trình qua mỗi lần trang tải lại, chống chạy trùng ở 2 tab, có nút Dừng / Thử lại / Bỏ qua.
- Chế độ "Dừng ở Preview để tôi tự bấm Apply".
