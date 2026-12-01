// 허스키 블록코딩 — 구글 로그인 + 구글 드라이브 저장/열기
// 권한: drive.file (이 웹앱이 만든 파일만 읽고 쓸 수 있음)
(function () {
    'use strict';

    const CLIENT_ID = '879054570737-sib00mqmv4muikg0b25skkifp576evl1.apps.googleusercontent.com';
    const HOSTED_DOMAIN = 'wonchon.ms.kr';
    const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
    const FOLDER_NAME = '허스키 블록코딩';
    const SB3_MIME = 'application/x.scratch.sb3';
    const API = 'https://www.googleapis.com/drive/v3';
    const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

    const state = {
        token: null,
        tokenExpires: 0,
        email: '',
        folderId: null,
        current: null, // {id, name}
        tokenClient: null,
        pending: null
    };

    // ---------------------------------------------------------------
    // 스타일
    // ---------------------------------------------------------------
    const css = `
.hd-menu{display:flex;align-items:center;gap:6px;margin-left:8px}
.hd-btn{height:32px;padding:0 12px;border-radius:8px;border:0;background:rgba(255,255,255,.18);color:#fff;
font:600 13px/1 "Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;cursor:pointer;white-space:nowrap}
.hd-btn:hover{background:rgba(255,255,255,.3)}
.hd-btn:disabled{opacity:.5;cursor:default}
.hd-user{color:#fff;font:500 12px "Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;opacity:.9;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hd-float{position:fixed;top:8px;right:240px;z-index:9998;display:flex;gap:6px;align-items:center;background:#3182f6;padding:4px 6px;border-radius:10px}
.hd-dim{position:fixed;inset:0;background:rgba(0,12,30,.45);z-index:10000;display:flex;align-items:center;justify-content:center}
.hd-modal{width:min(440px,92vw);max-height:80vh;display:flex;flex-direction:column;background:#fff;border-radius:16px;padding:24px;
font-family:"Pretendard Variable",Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#191f28}
.hd-modal h2{margin:0 0 6px;font-size:20px;font-weight:700}
.hd-modal p{margin:0 0 16px;color:#4e5968;font-size:14px;line-height:1.5}
.hd-modal input{width:100%;height:48px;border-radius:12px;border:1.5px solid #e5e8eb;padding:0 14px;font-size:16px;font-family:inherit;box-sizing:border-box;outline:none}
.hd-modal input:focus{border-color:#3182f6}
.hd-row{display:flex;gap:8px;margin-top:20px}
.hd-row button{flex:1;height:48px;border-radius:14px;border:0;font:600 16px inherit;font-family:inherit;cursor:pointer}
.hd-primary{background:#3182f6;color:#fff}.hd-primary:hover{background:#2272eb}
.hd-grey{background:#f2f4f6;color:#4e5968}.hd-grey:hover{background:#e5e8eb}
.hd-list{overflow:auto;margin:0 -8px;padding:0 8px;min-height:60px}
.hd-item{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:0;background:none;padding:12px 10px;border-radius:12px;cursor:pointer;font-family:inherit}
.hd-item:hover{background:#f2f4f6}
.hd-item .ic{width:40px;height:40px;border-radius:12px;background:#e8f3ff;display:grid;place-items:center;font-size:20px;flex:none}
.hd-item .n{font-size:16px;font-weight:600;color:#191f28}
.hd-item .m{font-size:13px;color:#8b95a1;margin-top:2px}
.hd-empty{color:#8b95a1;text-align:center;padding:24px 0;font-size:14px}
.hd-toast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);background:#191f28;color:#fff;padding:14px 20px;border-radius:14px;
font:600 15px "Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;z-index:10001;max-width:90vw;text-align:center}
.hd-toast.err{background:#e42939}
`;

    // ---------------------------------------------------------------
    // 작은 UI 도우미
    // ---------------------------------------------------------------
    let toastTimer = null;
    function toast (msg, isError) {
        let el = document.querySelector('.hd-toast');
        if (!el) {
            el = document.createElement('div');
            el.className = 'hd-toast';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.classList.toggle('err', Boolean(isError));
        el.style.display = 'block';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            el.style.display = 'none';
        }, isError ? 5000 : 2600);
    }

    function modal (build) {
        return new Promise(resolve => {
            const dim = document.createElement('div');
            dim.className = 'hd-dim';
            const box = document.createElement('div');
            box.className = 'hd-modal';
            dim.appendChild(box);
            const close = value => {
                dim.remove();
                resolve(value);
            };
            dim.addEventListener('mousedown', e => {
                if (e.target === dim) close(null);
            });
            dim.addEventListener('keydown', e => {
                if (e.key === 'Escape') close(null);
                e.stopPropagation(); // 편집기 단축키로 새지 않게
            });
            build(box, close);
            document.body.appendChild(dim);
            const first = box.querySelector('input, button');
            if (first) first.focus();
        });
    }

    const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

    // ---------------------------------------------------------------
    // 로그인 (Google Identity Services 토큰 방식)
    // ---------------------------------------------------------------
    function waitFor (test, timeout = 15000) {
        return new Promise((resolve, reject) => {
            const start = Date.now();
            (function tick () {
                if (test()) resolve();
                else if (Date.now() - start > timeout) reject(new Error('timeout'));
                else setTimeout(tick, 100);
            })();
        });
    }

    async function ensureTokenClient () {
        if (state.tokenClient) return;
        await waitFor(() => window.google && google.accounts && google.accounts.oauth2);
        state.tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPES,
            hd: HOSTED_DOMAIN,
            callback: resp => {
                const p = state.pending;
                state.pending = null;
                if (!p) return;
                if (resp.error) p.reject(new Error(resp.error));
                else p.resolve(resp);
            },
            error_callback: err => {
                const p = state.pending;
                state.pending = null;
                if (p) p.reject(new Error(err && err.type ? err.type : 'popup_error'));
            }
        });
    }

    async function signIn (interactive = true) {
        if (state.token && Date.now() < state.tokenExpires - 60000) return state.token;
        await ensureTokenClient();
        const resp = await new Promise((resolve, reject) => {
            state.pending = {resolve, reject};
            state.tokenClient.requestAccessToken({
                prompt: state.email ? '' : (interactive ? 'select_account' : ''),
                hint: state.email || undefined
            });
        });
        state.token = resp.access_token;
        state.tokenExpires = Date.now() + (Number(resp.expires_in || 3600) * 1000);
        if (!state.email) {
            try {
                const info = await api('https://www.googleapis.com/oauth2/v3/userinfo');
                state.email = info.email || '';
            } catch (e) { /* 이메일 없이도 진행 */ }
        }
        renderMenu();
        return state.token;
    }

    function signOut () {
        if (state.token && window.google) google.accounts.oauth2.revoke(state.token, () => {});
        state.token = null;
        state.tokenExpires = 0;
        state.email = '';
        state.folderId = null;
        state.current = null;
        renderMenu();
        toast('로그아웃했어요.');
    }

    async function api (url, options = {}) {
        const res = await fetch(url, {
            ...options,
            headers: {...(options.headers || {}), Authorization: `Bearer ${state.token}`}
        });
        if (!res.ok) {
            const text = await res.text();
            const err = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
            err.status = res.status;
            throw err;
        }
        const type = res.headers.get('content-type') || '';
        if (type.includes('application/json')) return res.json();
        return res.arrayBuffer();
    }

    // ---------------------------------------------------------------
    // 드라이브
    // ---------------------------------------------------------------
    async function getFolder () {
        if (state.folderId) return state.folderId;
        const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
        const found = await api(`${API}/files?q=${q}&fields=files(id,name)&spaces=drive`);
        if (found.files && found.files.length) {
            state.folderId = found.files[0].id;
        } else {
            const made = await api(`${API}/files?fields=id`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder'})
            });
            state.folderId = made.id;
        }
        return state.folderId;
    }

    function multipart (metadata, blob) {
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], {type: 'application/json'}));
        form.append('file', blob, metadata.name || 'project.sb3');
        return form;
    }

    async function uploadProject (name, overwriteId) {
        const blob = await window.vm.saveProjectSb3();
        const fileName = name.endsWith('.sb3') ? name : `${name}.sb3`;
        if (overwriteId) {
            return api(`${UPLOAD}/files/${overwriteId}?uploadType=multipart&fields=id,name`, {
                method: 'PATCH',
                body: multipart({name: fileName, mimeType: SB3_MIME}, blob)
            });
        }
        const folderId = await getFolder();
        return api(`${UPLOAD}/files?uploadType=multipart&fields=id,name`, {
            method: 'POST',
            body: multipart({name: fileName, mimeType: SB3_MIME, parents: [folderId]}, blob)
        });
    }

    async function listProjects () {
        const folderId = await getFolder();
        const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
        const res = await api(`${API}/files?q=${q}&orderBy=modifiedTime desc&pageSize=100&fields=files(id,name,modifiedTime)`);
        return res.files || [];
    }

    function projectTitle () {
        const input = document.querySelector('input[class*="project-title-input"], input[class*="title-field"]');
        const v = input && input.value && input.value.trim();
        if (!v || v === 'Project' || v === '프로젝트') return '';
        return v;
    }

    function setProjectTitle (name) {
        const input = document.querySelector('input[class*="project-title-input"], input[class*="title-field"]');
        if (!input) return;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, name);
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('blur', {bubbles: true}));
    }

    function friendlyError (e) {
        const m = String(e && e.message || e);
        if (m.includes('popup_closed') || m.includes('access_denied')) return '로그인을 취소했어요.';
        if (m.includes('popup_failed_to_open')) return '로그인 창이 막혔어요. 주소창 오른쪽의 팝업 차단을 풀어 주세요.';
        if (e && e.status === 401) return '로그인이 만료됐어요. 다시 시도해 주세요.';
        if (e && e.status === 403) return '드라이브에 접근할 수 없어요. 선생님께 알려 주세요.';
        if (e && e.status === 404) return '파일을 찾을 수 없어요. 드라이브에서 지워졌는지 확인해 주세요.';
        return '문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
    }

    async function withAuth (fn) {
        try {
            await signIn(true);
            return await fn();
        } catch (e) {
            if (e && e.status === 401) {
                state.token = null;
                try {
                    await signIn(true);
                    return await fn();
                } catch (e2) {
                    toast(friendlyError(e2), true);
                    return null;
                }
            }
            console.error('[drive]', e);
            toast(friendlyError(e), true);
            return null;
        }
    }

    // ---------------------------------------------------------------
    // 저장 / 열기 화면
    // ---------------------------------------------------------------
    async function saveFlow () {
        if (!window.vm) return;
        const token = await withAuth(async () => state.token);
        if (!token) return;
        const defaultName = (state.current && state.current.name.replace(/\.sb3$/, '')) || projectTitle() || '내 작품';
        const result = await modal((box, close) => {
            const overwrite = state.current;
            box.innerHTML = `<h2>드라이브에 저장</h2>
<p>내 구글 드라이브의 <b>${esc(FOLDER_NAME)}</b> 폴더에 저장돼요.</p>
<input type="text" maxlength="80" value="${esc(defaultName)}" aria-label="작품 이름">
<div class="hd-row">
  <button class="hd-grey" data-act="cancel">취소</button>
  ${overwrite ? '<button class="hd-grey" data-act="new">새 파일로 저장</button>' : ''}
  <button class="hd-primary" data-act="save">${overwrite ? '덮어쓰기' : '저장하기'}</button>
</div>`;
            const input = box.querySelector('input');
            setTimeout(() => input.select(), 0);
            const done = act => {
                const name = input.value.trim();
                if (act !== 'cancel' && !name) {
                    input.focus();
                    return;
                }
                close(act === 'cancel' ? null : {name, overwrite: act === 'save' && Boolean(overwrite)});
            };
            box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => done(b.dataset.act)));
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') done('save');
            });
        });
        if (!result) return;
        toast('저장하는 중이에요…');
        const saved = await withAuth(() => uploadProject(result.name, result.overwrite ? state.current.id : null));
        if (saved) {
            state.current = {id: saved.id, name: saved.name};
            setProjectTitle(saved.name.replace(/\.sb3$/, ''));
            renderMenu();
            toast(`드라이브에 저장했어요: ${saved.name}`);
        }
    }

    async function openFlow () {
        if (!window.vm) return;
        const files = await withAuth(() => listProjects());
        if (!files) return;
        const picked = await modal((box, close) => {
            const items = files.map(f => {
                const d = new Date(f.modifiedTime);
                const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                return `<button class="hd-item" data-id="${esc(f.id)}"><span class="ic">🧩</span>
<span><div class="n">${esc(f.name.replace(/\.sb3$/, ''))}</div><div class="m">${when} 저장</div></span></button>`;
            }).join('');
            box.innerHTML = `<h2>드라이브에서 열기</h2>
<p>이 사이트에서 저장한 작품만 보여요.</p>
<div class="hd-list">${items || '<div class="hd-empty">아직 저장한 작품이 없어요.</div>'}</div>
<div class="hd-row"><button class="hd-grey" data-act="cancel">닫기</button></div>`;
            box.querySelectorAll('.hd-item').forEach(b => b.addEventListener('click', () => {
                close(files.find(f => f.id === b.dataset.id));
            }));
            box.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));
        });
        if (!picked) return;
        toast('불러오는 중이에요…');
        const data = await withAuth(() => api(`${API}/files/${picked.id}?alt=media`));
        if (!data) return;
        try {
            await window.vm.loadProject(data);
            state.current = {id: picked.id, name: picked.name};
            setProjectTitle(picked.name.replace(/\.sb3$/, ''));
            renderMenu();
            toast(`불러왔어요: ${picked.name}`);
        } catch (e) {
            console.error('[drive]', e);
            toast('작품 파일을 열 수 없어요. 파일이 손상됐을 수 있어요.', true);
        }
    }

    // ---------------------------------------------------------------
    // 메뉴 막대에 버튼 넣기
    // ---------------------------------------------------------------
    let menuEl = null;

    function renderMenu () {
        if (!menuEl) return;
        const loggedIn = Boolean(state.token);
        menuEl.innerHTML = loggedIn ?
            `<span class="hd-user" title="${esc(state.email)}">${esc(state.email.split('@')[0] || '로그인됨')}</span>
<button class="hd-btn" data-act="save">☁️ 드라이브에 저장</button>
<button class="hd-btn" data-act="open">📂 드라이브에서 열기</button>
<button class="hd-btn" data-act="out" title="로그아웃">로그아웃</button>` :
            `<button class="hd-btn" data-act="login">구글로 로그인</button>
<button class="hd-btn" data-act="save">☁️ 드라이브에 저장</button>
<button class="hd-btn" data-act="open">📂 드라이브에서 열기</button>`;
        menuEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            const act = b.dataset.act;
            if (act === 'login') {
                withAuth(async () => toast(`${state.email || '구글 계정'}으로 로그인했어요.`));
            } else if (act === 'save') saveFlow();
            else if (act === 'open') openFlow();
            else if (act === 'out') signOut();
        }));
    }

    function mountMenu () {
        if (menuEl && document.body.contains(menuEl)) return;
        menuEl = document.createElement('div');
        menuEl.className = 'hd-menu';
        const bar = document.querySelector('[class*="menu-bar_main-menu"]');
        if (bar) {
            bar.appendChild(menuEl);
        } else {
            menuEl.classList.add('hd-float');
            document.body.appendChild(menuEl);
        }
        renderMenu();
    }

    function start () {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        // 편집기가 화면을 다시 그릴 때 버튼이 사라지면 다시 넣는다
        const observer = new MutationObserver(() => mountMenu());
        waitFor(() => document.querySelector('[class*="menu-bar_main-menu"]') && window.vm, 30000)
            .then(() => {
                mountMenu();
                observer.observe(document.body, {childList: true, subtree: true});
            })
            .catch(() => mountMenu());
        // Ctrl/Cmd + Shift + S 로 드라이브 저장
        document.addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
                e.preventDefault();
                saveFlow();
            }
        }, true);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();

    window.__huskyDrive = {state, saveFlow, openFlow};
})();
