# VS Code Extension Workspace

Monorepo này dùng để phát triển, kiểm thử và đóng gói nhiều Visual Studio Code extension trong cùng một codebase.

## Cấu trúc

```text
.
├── extensions/            # Mỗi thư mục con là một VS Code extension độc lập
│   ├── vc-smart-git/      # Git, lịch sử và xử lý merge
│   └── vc-smart-search/   # Tìm file và nội dung trong dự án
├── packages/              # Thư viện dùng chung giữa các extension (khi cần)
├── scripts/               # Công cụ build, package và tạo extension mới
├── artifacts/             # File .vsix được tạo ra (không commit)
└── tsconfig.base.json     # Quy tắc TypeScript dùng chung
```

Chi tiết tính năng và hướng dẫn sử dụng VC Smart Git nằm tại [extensions/vc-smart-git/README.md](extensions/vc-smart-git/README.md).

VC Smart Search thêm Shift hai lần để tìm file và thay phím tắt tìm nội dung dự án. Xem [hướng dẫn VC Smart Search](extensions/vc-smart-search/README.md).

## Bắt đầu

```bash
npm install
npm run check
npm test
npm run package
```

Các lệnh ở root chạy trên tất cả workspace có khai báo script tương ứng. File `.vsix` được ghi vào `artifacts/`.

Chỉ thao tác với một extension:

```bash
npm run compile --workspace vc-smart-git
npm test --workspace vc-smart-git
npm run package --workspace vc-smart-git
```

## Tạo extension mới

```bash
npm run create:extension -- my-extension node
npm run create:extension -- my-web-extension web
npm run create:extension -- my-color-theme theme
npm install
```

Ba template được hỗ trợ:

- `node`: extension chạy trong Node extension host, dùng TypeScript.
- `web`: extension chạy được trong VS Code for the Web, bundle bằng esbuild.
- `theme`: color theme dạng khai báo, không cần bước compile.

Sau khi tạo, cập nhật `publisher`, `description` và nội dung extension trong `extensions/<tên-extension>/package.json`.

## Thêm loại extension khác

Mỗi thư mục trong `extensions/*` chỉ cần một `package.json` hợp lệ. Root tự gọi các script `clean`, `compile`, `check`, `test`, `watch` và `package` nếu extension có khai báo chúng. Vì vậy language extension, debugger, formatter hoặc extension pack có thể dùng toolchain riêng mà không ảnh hưởng các extension còn lại.

## Debug VC Smart Git

Mở repository bằng VS Code, chọn **Run VC Smart Git** trong Run and Debug rồi nhấn `F5`. Task build tương ứng sẽ chạy trước khi Extension Development Host được mở.

## License

[MIT](LICENSE)
