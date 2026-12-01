// 공통 머리말/꼬리말과 예제 링크 처리
(function () {
    const LOGO = '<svg viewBox="0 0 40 40"><rect x="3" y="7" width="34" height="26" rx="7" fill="#E8743B"/>' +
        '<circle cx="20" cy="20" r="8" fill="#fff"/><circle cx="20" cy="20" r="4" fill="#333"/>' +
        '<circle cx="31" cy="12" r="2" fill="#fff"/></svg>';
    const pages = [
        ['index.html', '홈', 'home'],
        ['start.html', '연결하기', 'start'],
        ['blocks.html', '블록 사전', 'blocks'],
        ['examples.html', '예제', 'examples'],
        ['lessons.html', '수업 안내', 'lessons'],
        ['worksheet.html', '활동지', 'worksheet']
    ];
    const current = document.body.dataset.page;
    const header = document.getElementById('site-header');
    if (header) {
        header.outerHTML = `<header class="site"><div class="inner">
<a class="logo" href="index.html">${LOGO}<span>허스키 블록코딩</span></a>
<nav class="main">${pages.map(([href, label, key]) =>
        `<a href="${href}"${key === current ? ' class="on"' : ''}>${label}</a>`).join('')}</nav>
<a class="btn small" href="app/editor.html" target="_blank" rel="noopener">편집기 열기 ↗</a>
</div></header>`;
    }
    const footer = document.getElementById('site-footer');
    if (footer) {
        footer.outerHTML = `<footer class="site">허스키 블록코딩 · 원촌중학교 정보 수업용<br>
편집기는 오픈소스 <a href="https://turbowarp.org/" target="_blank" rel="noopener">TurboWarp</a>(GPL-3.0)를 수정해 만들었습니다.
Scratch는 MIT 미디어랩의 상표이며, 이 사이트는 Scratch 팀과 관계가 없습니다.</footer>`;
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

    // 브라우저 지원 확인 배지
    const support = document.getElementById('serial-support');
    if (support) {
        if ('serial' in navigator) {
            support.className = 'tip';
            support.textContent = '✅ 지금 쓰는 브라우저는 USB 연결(Web Serial)을 지원해요.';
        } else {
            support.className = 'note';
            support.textContent = '⚠️ 지금 쓰는 브라우저는 USB 연결을 지원하지 않아요. 크롬·엣지·웨일(PC용)로 열어 주세요. 가상 모드는 사용할 수 있어요.';
        }
    }
})();
