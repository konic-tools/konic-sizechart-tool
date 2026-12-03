# Changelog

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
