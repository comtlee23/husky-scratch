# 허스키 블록코딩

허스키렌즈(프로)를 USB로 연결해 브라우저에서 블록코딩을 하는 학교 수업용 웹사이트입니다.
로그인도 설치도 필요 없고, 모든 파일이 정적 파일이라 아무 웹 호스팅에나 올리면 됩니다.

## 폴더 구성

| 경로 | 내용 |
|---|---|
| `index.html` 등 | 수업 안내 사이트 (홈, 연결하기, 블록 사전, 예제, 수업 안내, 활동지) |
| `app/` | 블록코딩 편집기 (TurboWarp를 학교용으로 수정해 빌드한 결과물) |
| `extensions/huskylens.js` | 허스키렌즈 블록 확장 (Web Serial 통신 + 가상 모드) |
| `examples/*.sb3` | 예제 프로젝트 7개 |
| `source/` | 편집기 수정 내역(패치), 예제 생성 스크립트 |

## 배포하기 (GitHub Pages 예시)

1. GitHub에서 새 저장소를 만들고(공개 저장소), 이 폴더의 내용을 **그대로** 올립니다. (`.nojekyll` 파일도 포함)
2. 저장소 **Settings → Pages → Build and deployment**에서 `Deploy from a branch`, 브랜치 `main`, 폴더 `/ (root)`를 고릅니다.
3. 몇 분 뒤 `https://<계정>.github.io/<저장소>/` 주소로 접속합니다.

> USB 연결(Web Serial)은 **https** 주소에서만 동작합니다. GitHub Pages, Netlify, Cloudflare Pages 모두 https라 괜찮습니다.
> 내 컴퓨터에서 시험할 때는 이 폴더에서 `python -m http.server 8000`을 실행하고 `http://localhost:8000`으로 여세요.

## 학교 PC에서 처음 확인할 것

1. 허스키렌즈 `General Settings → Protocol Type`을 **Serial 115200**으로 저장
2. USB로 꽂은 뒤 장치 관리자 → 포트(COM & LPT)에 **Silicon Labs CP210x**가 보이는지 확인
   (안 보이면 CP210x 드라이버가 필요한 PC입니다)
3. 편집기에서 🔌 USB 연결 → 허스키렌즈 창의 점이 초록색이 되면 성공
   - 노란 점(응답 없음)이면 창의 속도 값을 9600 / 1000000으로 바꿔 다시 연결해 보세요.

## 동작 방식

- 편집기는 시작할 때 `extensions/huskylens.js`를 자동으로 불러오고, 이 파일만 샌드박스 없이 실행되도록 허용합니다.
- 확장은 허스키렌즈 공개 시리얼 프로토콜(`55 AA 11 len cmd data checksum`)로
  결과 요청(0x20)을 초당 약 15회 보내고, 응답(0x29 정보, 0x2A 박스, 0x2B 화살표)을 해석해 블록 값으로 제공합니다.
- 기능 바꾸기(0x2D), 학습(0x36), 잊기(0x37) 명령도 지원합니다.
- QR코드(7)·바코드(8) 기능 번호는 허스키렌즈 프로 펌웨어 기준이며, 실제 기기에서 확인이 필요합니다.

## 편집기 다시 빌드하기 (수정이 필요할 때만)

```bash
git clone https://github.com/TurboWarp/scratch-gui.git && cd scratch-gui
git checkout $(cat ../source/turbowarp-gui-commit.txt)
git apply ../source/turbowarp-gui.patch
npm ci --ignore-scripts
mkdir -p src/generated && echo "module.exports = '';" > src/generated/microbit-hex-url.cjs
python3 ../source/patch-scratch-vm.py .
NODE_ENV=production SKIP_DIST=1 npx webpack --bail
# build/ 폴더 내용을 app/ 에 덮어쓰기
```

## 라이선스

편집기(`app/`)는 TurboWarp(GPL-3.0)를 수정한 것이므로 GPL-3.0을 따릅니다. 수정 내역은 `source/`에 공개되어 있습니다.
Scratch는 MIT 미디어랩의 상표이며 이 사이트는 Scratch 팀, TurboWarp와 관계가 없습니다.

## 구글 드라이브 저장 기능

- `assets/drive.js`가 편집기 메뉴에 로그인·드라이브 저장·열기 버튼을 넣습니다. (`app/editor.html`의 `</head>` 앞에서 불러옴)
- 편집기를 다시 빌드하면 `app/editor.html`에 아래 두 줄을 다시 넣어야 합니다.
  `<script src="https://accounts.google.com/gsi/client" async defer></script><script src="../assets/drive.js?v=1" defer></script>`
- 권한은 `drive.file`(이 앱이 만든 파일만 접근)이며, 작품은 학생 드라이브의 "허스키 블록코딩" 폴더에 저장됩니다.
- OAuth 클라이언트 ID는 `assets/drive.js` 맨 위 `CLIENT_ID`에 있습니다. 승인된 JavaScript 원본: `https://comtlee23.github.io`
