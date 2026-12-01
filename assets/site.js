// 공통 머리말/꼬리말과 예제 링크 처리
(function () {
    const pages = [
        ['index.html', '홈', 'home'],
        ['basics.html', '허스키렌즈 알아보기', 'basics'],
        ['start.html', '연결하기', 'start'],
        ['examples.html', '예제', 'examples'],
        ['blocks.html', '블록 사전', 'blocks'],
        ['lessons.html', '수업 안내', 'lessons'],
        ['worksheet.html', '활동지', 'worksheet']
    ];
    const current = document.body.dataset.page;
    const header = document.getElementById('site-header');
    if (header) {
        header.outerHTML = `<header class="topbar"><div class="inner">
<a class="brand" href="index.html"><span class="mark">📷</span><span>허스키 블록코딩</span></a>
<nav class="nav">${pages.map(([href, label, key]) =>
        `<a href="${href}"${key === current ? ' class="on" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
<a class="btn m cta" href="app/editor.html" target="_blank" rel="noopener">편집기 열기</a>
</div></header>`;
    }
    const footer = document.getElementById('site-footer');
    if (footer) {
        footer.outerHTML = `<footer class="footer"><div class="inner">
<b>허스키 블록코딩</b> · 원촌중학교 정보 수업용<br>
편집기는 오픈소스 <a href="https://turbowarp.org/" target="_blank" rel="noopener">TurboWarp</a>(GPL-3.0)를 고쳐서 만들었어요.
Scratch는 MIT 미디어랩의 상표이고, 이 사이트는 Scratch·TurboWarp와 관계가 없어요.</div></footer>`;
    }

    // data-example="ex01-face-robot.sb3" 링크를 편집기 주소로 바꾼다
    document.querySelectorAll('[data-example]').forEach(a => {
        const file = a.dataset.example;
        const abs = new URL(`examples/${file}`, location.href).href;
        if (a.dataset.mode === 'download') {
            a.href = `examples/${file}`;
            a.setAttribute('download', file);
        } else {
            a.href = `app/editor.html?project_url=${encodeURIComponent(abs)}`;
            a.target = '_blank';
            a.rel = 'noopener';
        }
    });

    // 브라우저 지원 확인
    const support = document.getElementById('serial-support');
    if (support) {
        const ok = 'serial' in navigator;
        support.className = ok ? 'callout blue' : 'callout warn';
        support.innerHTML = ok ?
            '<span class="ic">✅</span><span>지금 쓰는 브라우저에서 <b>허스키렌즈를 연결할 수 있어요.</b></span>' :
            '<span class="ic">⚠️</span><span>이 브라우저에서는 USB 연결이 안 돼요. <b>크롬·엣지·웨일(PC)</b>로 열어 주세요. 가상 모드는 쓸 수 있어요.</span>';
    }
})();
