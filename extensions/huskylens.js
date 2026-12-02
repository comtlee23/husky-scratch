// 허스키렌즈 블록 확장 (TurboWarp unsandboxed extension)
// - Web Serial API로 USB에 연결된 허스키렌즈(프로)와 직접 통신합니다.
// - 기기가 없을 때는 "가상 허스키렌즈" 모드로 같은 블록을 연습할 수 있습니다.
// 프로토콜: 55 AA 11 [len] [cmd] [data...] [checksum]
(function (Scratch) {
    'use strict';

    if (!Scratch.extensions.unsandboxed) {
        throw new Error('허스키렌즈 확장은 샌드박스 없이 실행해야 합니다.');
    }

    // ---------------------------------------------------------------
    // 프로토콜 상수
    // ---------------------------------------------------------------
    const CMD = {
        REQUEST: 0x20,
        REQUEST_KNOCK: 0x2C,
        REQUEST_ALGORITHM: 0x2D,
        REQUEST_LEARN: 0x36,
        REQUEST_FORGET: 0x37,
        RETURN_INFO: 0x29,
        RETURN_BLOCK: 0x2A,
        RETURN_ARROW: 0x2B,
        RETURN_OK: 0x2E
    };

    const ALGORITHMS = [
        {text: '얼굴 인식', value: '0'},
        {text: '물체 추적', value: '1'},
        {text: '물체 인식', value: '2'},
        {text: '라인 추적', value: '3'},
        {text: '색 인식', value: '4'},
        {text: '태그 인식', value: '5'},
        {text: '물체 분류', value: '6'},
        {text: 'QR코드 인식 (프로)', value: '7'},
        {text: '바코드 인식 (프로)', value: '8'}
    ];
    const algorithmName = v => (ALGORITHMS.find(a => a.value === String(v)) || {text: '?'}).text;

    const CAM_W = 320;
    const CAM_H = 240;

    /** 명령 프레임 만들기 */
    const buildFrame = (cmd, data = []) => {
        const bytes = [0x55, 0xAA, 0x11, data.length, cmd, ...data];
        const sum = bytes.reduce((a, b) => a + b, 0) & 0xFF;
        bytes.push(sum);
        return new Uint8Array(bytes);
    };
    const int16 = n => [n & 0xFF, (n >> 8) & 0xFF];
    const readInt16 = (d, i) => {
        const v = d[i] | (d[i + 1] << 8);
        return v >= 0x8000 ? v - 0x10000 : v;
    };

    /**
     * 수신 바이트를 모아 완성된 프레임을 꺼내는 파서
     */
    class FrameParser {
        constructor () {
            this.buf = [];
        }
        push (chunk) {
            for (const b of chunk) this.buf.push(b);
            const frames = [];
            for (;;) {
                // 헤더(55 AA) 찾기
                let start = -1;
                for (let i = 0; i < this.buf.length - 1; i++) {
                    if (this.buf[i] === 0x55 && this.buf[i + 1] === 0xAA) {
                        start = i;
                        break;
                    }
                }
                if (start < 0) {
                    // 마지막 바이트가 0x55일 수 있으니 남겨 둔다
                    this.buf = this.buf.length && this.buf[this.buf.length - 1] === 0x55 ? [0x55] : [];
                    break;
                }
                if (start > 0) this.buf.splice(0, start);
                if (this.buf.length < 6) break;
                const len = this.buf[3];
                const total = 6 + len;
                if (this.buf.length < total) break;
                const frame = this.buf.slice(0, total);
                const sum = frame.slice(0, total - 1).reduce((a, b) => a + b, 0) & 0xFF;
                if (sum === frame[total - 1]) {
                    frames.push({cmd: frame[4], data: frame.slice(5, 5 + len)});
                    this.buf.splice(0, total);
                } else {
                    // 체크섬 오류: 헤더 한 바이트를 버리고 다시 찾는다
                    this.buf.splice(0, 1);
                }
            }
            return frames;
        }
    }

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // ---------------------------------------------------------------
    // 시리얼 연결
    // ---------------------------------------------------------------
    class HuskyLensSerial {
        constructor (onFrame, onStatus) {
            this.port = null;
            this.reader = null;
            this.writer = null;
            this.parser = new FrameParser();
            this.onFrame = onFrame;
            this.onStatus = onStatus;
            this.connected = false;
            this.rxBytes = 0;
            this.rxSample = [];
            this.lastRxAt = 0;
        }

        static supported () {
            return typeof navigator !== 'undefined' && 'serial' in navigator;
        }

        async open (port, baudRate) {
            // 이전 시도에서 열린 채 남아 있으면 먼저 닫는다
            if (port.readable || port.writable) {
                try {
                    await port.close();
                } catch (e) { /* ignore */ }
            }
            await port.open({baudRate});
            this.port = port;
            this.writer = port.writable.getWriter();
            this.connected = true;
            this.loopPromise = this.readLoop();
        }

        async readLoop () {
            while (this.port && this.port.readable && this.connected) {
                this.reader = this.port.readable.getReader();
                try {
                    for (;;) {
                        const {value, done} = await this.reader.read();
                        if (done) break;
                        if (value) {
                            this.rxBytes += value.length;
                            this.lastRxAt = Date.now();
                            if (this.rxSample.length < 400) this.rxSample.push(...value.slice(0, 400 - this.rxSample.length));
                            for (const f of this.parser.push(value)) this.onFrame(f);
                        }
                    }
                } catch (e) {
                    // 케이블이 빠진 경우 등
                    break;
                } finally {
                    try {
                        this.reader.releaseLock();
                    } catch (e) { /* ignore */ }
                }
            }
            if (this.connected) {
                this.loopPromise = null;
                await this.close();
                this.onStatus('disconnected');
            }
        }

        async write (bytes) {
            if (!this.writer) throw new Error('not connected');
            await this.writer.write(bytes);
        }

        async close () {
            this.connected = false;
            const port = this.port;
            try {
                if (this.reader) await this.reader.cancel();
            } catch (e) { /* ignore */ }
            // 읽기 루프가 잠금을 풀 때까지 기다린다 (풀리기 전에 닫으면 포트가 열린 채 남음)
            if (this.loopPromise) {
                await Promise.race([this.loopPromise, sleep(1000)]);
            }
            try {
                if (this.writer) this.writer.releaseLock();
            } catch (e) { /* ignore */ }
            try {
                if (port) await port.close();
            } catch (e) {
                console.warn('[huskylens] port close failed', e);
            }
            this.port = null;
            this.reader = null;
            this.writer = null;
        }
    }

    // ---------------------------------------------------------------
    // 상태 패널 (연결 버튼, 가상 허스키렌즈)
    // ---------------------------------------------------------------
    // 0번은 '학습되지 않은 물체(ID 0)'
    const SIM_COLORS = ['#8b95a1', '#f04452', '#3182f6', '#03b26c', '#fe9800', '#a234c7'];

    const css = `
#hl-panel{position:fixed;right:16px;bottom:16px;width:264px;background:#fff;border:1px solid #e5e8eb;border-radius:16px;
box-shadow:0 8px 24px rgba(25,31,40,.12);font-family:"Pretendard Variable",Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;
font-size:13px;color:#191f28;z-index:9999;user-select:none;-webkit-font-smoothing:antialiased}
#hl-panel .hl-head{display:flex;align-items:center;gap:8px;padding:12px 14px;cursor:move;font-weight:700;font-size:14px}
#hl-panel .hl-head .hl-dot{width:8px;height:8px;border-radius:50%;background:#b0b8c1}
#hl-panel .hl-head .hl-title{flex:1}
#hl-panel .hl-head button{background:#f2f4f6;border:0;color:#6b7684;width:26px;height:26px;border-radius:8px;cursor:pointer;font-size:12px}
#hl-panel .hl-body{padding:0 14px 14px}
#hl-panel.hl-min .hl-body{display:none}
#hl-panel .hl-row{display:flex;gap:6px;margin-bottom:8px;align-items:center}
#hl-panel .hl-btn{flex:1;height:38px;border-radius:10px;border:0;background:#e8f3ff;color:#1b64da;font:600 13px/1 inherit;font-family:inherit;cursor:pointer}
#hl-panel .hl-btn.hl-primary{background:#3182f6;color:#fff}
#hl-panel .hl-btn:hover{filter:brightness(.97)}
#hl-panel .hl-btn:disabled{opacity:.4;cursor:default}
#hl-panel select{flex:1;height:32px;padding:0 8px;border-radius:8px;border:0;background:#f2f4f6;color:#4e5968;font:500 12px inherit;font-family:inherit}
#hl-panel .hl-msg{font-size:12.5px;color:#4e5968;line-height:1.5;margin-bottom:10px}
#hl-panel .hl-result{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:#4e5968;background:#f9fafb;border-radius:10px;padding:8px 10px;max-height:120px;overflow:auto;white-space:pre-wrap;word-break:break-all;user-select:text}
#hl-panel .hl-sim{display:none;margin-top:10px}
#hl-panel.hl-sim-on .hl-sim{display:block}
#hl-panel canvas{width:100%;border-radius:10px;background:#191f28;display:block;cursor:pointer;touch-action:none}
#hl-panel .hl-ids{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin-top:8px}
#hl-panel .hl-ids button{height:30px;border-radius:8px;border:1.5px solid #e5e8eb;background:#fff;font-weight:700;cursor:pointer;font-size:11px;font-family:inherit;padding:0}
#hl-panel .hl-tip{font-size:11px;color:#8b95a1;margin-top:6px;line-height:1.45}
`;

    class Panel {
        constructor (ext) {
            this.ext = ext;
            this.el = null;
            this.dragging = null;
        }

        mount () {
            if (this.el || typeof document === 'undefined') return;
            const style = document.createElement('style');
            style.textContent = css;
            document.head.appendChild(style);

            const el = document.createElement('div');
            el.id = 'hl-panel';
            el.innerHTML = `
<div class="hl-head"><span class="hl-dot"></span><span class="hl-title">허스키렌즈</span>
<button class="hl-minbtn" title="접기/펴기">—</button></div>
<div class="hl-body">
  <div class="hl-msg hl-status">USB로 꽂고 연결을 눌러 주세요</div>
  <div class="hl-row">
    <select class="hl-baud" title="허스키렌즈 설정의 Protocol Type과 같게 맞추세요">
      <option value="9600">속도 9600</option>
      <option value="115200" selected>속도 115200</option>
      <option value="1000000">속도 1000000</option>
    </select>
  </div>
  <div class="hl-row">
    <button class="hl-btn hl-primary hl-connect">USB 연결</button>
    <button class="hl-btn hl-simbtn">가상 모드</button>
  </div>
  <div class="hl-result">인식 결과가 여기에 보여요</div>
  <div class="hl-sim">
    <canvas width="320" height="240"></canvas>
    <div class="hl-ids"></div>
    <div class="hl-tip">① 초록 깃발로 코드를 실행하고 ② ID 버튼으로 물체를 나타내거나 숨기고 ③ 상자를 끌어 움직여 보세요. '미학습'은 처음 보는 물체(ID 0)예요.</div>
  </div>
</div>`;
            document.body.appendChild(el);
            this.el = el;

            const head = el.querySelector('.hl-head');
            head.addEventListener('pointerdown', e => {
                if (e.target.tagName === 'BUTTON') return;
                const r = el.getBoundingClientRect();
                this.dragging = {dx: e.clientX - r.left, dy: e.clientY - r.top};
                head.setPointerCapture(e.pointerId);
            });
            head.addEventListener('pointermove', e => {
                if (!this.dragging) return;
                el.style.left = `${Math.max(0, e.clientX - this.dragging.dx)}px`;
                el.style.top = `${Math.max(0, e.clientY - this.dragging.dy)}px`;
                el.style.right = 'auto';
                el.style.bottom = 'auto';
            });
            head.addEventListener('pointerup', () => {
                this.dragging = null;
            });
            el.querySelector('.hl-minbtn').addEventListener('click', () => {
                el.classList.toggle('hl-min');
            });
            el.querySelector('.hl-connect').addEventListener('click', () => {
                if (this.ext.serial && this.ext.serial.connected) this.ext.disconnect();
                else this.ext.connectWithPrompt();
            });
            el.querySelector('.hl-simbtn').addEventListener('click', () => {
                this.ext.setSimulation(!this.ext.simulation);
            });

            // 가상 허스키렌즈 ID 버튼
            const ids = el.querySelector('.hl-ids');
            for (let i = 0; i <= 5; i++) {
                const b = document.createElement('button');
                b.textContent = i === 0 ? '미학습' : `ID${i}`;
                if (i === 0) b.title = '학습되지 않은 물체 (ID 0)';
                b.dataset.id = i;
                b.addEventListener('click', () => {
                    const s = this.ext.sim[i];
                    s.visible = !s.visible;
                    this.ext.refreshSimulation();
                });
                ids.appendChild(b);
            }

            // 캔버스에서 상자 끌기
            const canvas = el.querySelector('canvas');
            const toCam = e => {
                const r = canvas.getBoundingClientRect();
                return {
                    x: (e.clientX - r.left) * CAM_W / r.width,
                    y: (e.clientY - r.top) * CAM_H / r.height
                };
            };
            let drag = null;
            canvas.addEventListener('pointerdown', e => {
                const p = toCam(e);
                for (let i = 5; i >= 0; i--) {
                    const s = this.ext.sim[i];
                    if (s.visible && Math.abs(p.x - s.x) < s.w / 2 && Math.abs(p.y - s.y) < s.h / 2) {
                        drag = {id: i, ox: p.x - s.x, oy: p.y - s.y};
                        canvas.setPointerCapture(e.pointerId);
                        break;
                    }
                }
            });
            canvas.addEventListener('pointermove', e => {
                if (!drag) return;
                const p = toCam(e);
                const s = this.ext.sim[drag.id];
                s.x = Math.round(Math.min(CAM_W, Math.max(0, p.x - drag.ox)));
                s.y = Math.round(Math.min(CAM_H, Math.max(0, p.y - drag.oy)));
                this.ext.refreshSimulation();
            });
            canvas.addEventListener('pointerup', () => {
                drag = null;
            });

            this.update();
        }

        update () {
            if (!this.el) return;
            const ext = this.ext;
            const dot = this.el.querySelector('.hl-dot');
            const status = this.el.querySelector('.hl-status');
            const connectBtn = this.el.querySelector('.hl-connect');
            const simBtn = this.el.querySelector('.hl-simbtn');
            const connected = ext.serial && ext.serial.connected;

            this.el.classList.toggle('hl-sim-on', ext.simulation);
            if (ext.simulation) {
                dot.style.background = '#a234c7';
                status.textContent = `가상 허스키렌즈로 연습 중이에요 · ${algorithmName(ext.algorithm)}`;
            } else if (ext.connecting) {
                dot.style.background = '#ffc342';
                status.textContent = ext.message;
            } else if (connected) {
                dot.style.background = ext.lastResponseOk ? '#03b26c' : '#ffc342';
                status.textContent = ext.lastResponseOk ?
                    `연결됐어요 · ${algorithmName(ext.algorithm)}` :
                    '대답이 없어요. 기기 설정의 속도와 아래 속도를 같게 맞춰 주세요.';
            } else {
                dot.style.background = '#b0b8c1';
                status.textContent = ext.message || 'USB로 꽂고 연결을 눌러 주세요';
            }
            connectBtn.textContent = connected ? '연결 끊기' : 'USB 연결';
            connectBtn.disabled = ext.simulation;
            simBtn.textContent = ext.simulation ? '가상 모드 끄기' : '가상 모드';
            simBtn.disabled = Boolean(connected);

            const res = this.el.querySelector('.hl-result');
            if (!connected && !ext.simulation && ext.diagText) {
                res.textContent = ext.diagText;
            } else if (ext.objects.length === 0) {
                res.textContent = '아직 보이는 게 없어요';
            } else {
                res.textContent = ext.objects.map(o => (
                    `ID ${o.id}  x:${o.x} y:${o.y} 너비:${o.w} 높이:${o.h}`
                )).join('\n');
            }

            this.el.querySelectorAll('.hl-ids button').forEach(b => {
                const i = Number(b.dataset.id);
                const on = ext.sim[i].visible;
                b.style.borderColor = SIM_COLORS[i];
                b.style.background = on ? SIM_COLORS[i] : '#fff';
                b.style.color = on ? '#fff' : SIM_COLORS[i];
            });
            if (ext.simulation) this.draw();
        }

        draw () {
            const canvas = this.el.querySelector('canvas');
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#191f28';
            ctx.fillRect(0, 0, CAM_W, CAM_H);
            ctx.strokeStyle = 'rgba(255,255,255,.25)';
            ctx.beginPath();
            ctx.moveTo(CAM_W / 2, CAM_H / 2 - 8);
            ctx.lineTo(CAM_W / 2, CAM_H / 2 + 8);
            ctx.moveTo(CAM_W / 2 - 8, CAM_H / 2);
            ctx.lineTo(CAM_W / 2 + 8, CAM_H / 2);
            ctx.stroke();
            for (let i = 0; i <= 5; i++) {
                const s = this.ext.sim[i];
                if (!s.visible) continue;
                const label = i === 0 ? 'ID0' : `ID${i}`;
                ctx.strokeStyle = SIM_COLORS[i];
                ctx.lineWidth = 3;
                ctx.strokeRect(s.x - (s.w / 2), s.y - (s.h / 2), s.w, s.h);
                ctx.fillStyle = SIM_COLORS[i];
                ctx.fillRect(s.x - (s.w / 2), s.y - (s.h / 2) - 18, 44, 18);
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 13px sans-serif';
                ctx.fillText(label, s.x - (s.w / 2) + 6, s.y - (s.h / 2) - 4);
            }
        }
    }

    // ---------------------------------------------------------------
    // 확장 본체
    // ---------------------------------------------------------------
    class HuskyLensExtension {
        constructor () {
            this.serial = null;
            this.objects = []; // {id, x, y, w, h, kind}
            this.learnedTotal = 0;
            this.algorithm = '0';
            this.simulation = false;
            this.lastResponseOk = false;
            this.message = '';
            this.queue = Promise.resolve();
            this.pending = null;
            this.updateWaiters = [];
            this.sim = {};
            for (let i = 0; i <= 5; i++) {
                this.sim[i] = {visible: false, x: 50 + (i * 44), y: 120, w: 56, h: 56};
            }
            this.panel = new Panel(this);

            if (typeof document !== 'undefined') {
                if (document.body) this.panel.mount();
                else window.addEventListener('DOMContentLoaded', () => this.panel.mount());
            }

            // 창을 열 때 자동으로 연결하지 않는다 (포트를 열면 허스키렌즈가 재부팅되기 때문)
        }

        getInfo () {
            return {
                id: 'huskylens',
                name: '허스키렌즈',
                color1: '#E8743B',
                color2: '#C95F2B',
                color3: '#A84E23',
                menuIconURI: 'data:image/svg+xml;base64,' + btoa(
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect x="3" y="7" width="34" height="26" rx="6" fill="#E8743B" stroke="#fff" stroke-width="2"/><circle cx="20" cy="20" r="8" fill="#fff"/><circle cx="20" cy="20" r="4" fill="#333"/><circle cx="31" cy="12" r="2" fill="#fff"/></svg>'
                ),
                blocks: [
                    {
                        func: 'connectButton',
                        blockType: Scratch.BlockType.BUTTON,
                        text: '🔌 허스키렌즈 USB 연결'
                    },
                    {
                        func: 'simButton',
                        blockType: Scratch.BlockType.BUTTON,
                        text: '🎮 가상 허스키렌즈 켜기/끄기'
                    },
                    {
                        opcode: 'isConnected',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: '허스키렌즈가 연결되었는가?'
                    },
                    '---',
                    {
                        opcode: 'setAlgorithm',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '허스키렌즈 기능을 [ALGO] (으)로 바꾸기',
                        arguments: {
                            ALGO: {type: Scratch.ArgumentType.STRING, menu: 'algorithms', defaultValue: '0'}
                        }
                    },
                    {
                        opcode: 'refresh',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '인식 결과 새로 받기'
                    },
                    '---',
                    {
                        opcode: 'whenAppears',
                        blockType: Scratch.BlockType.HAT,
                        text: 'ID [ID] 이(가) 나타났을 때',
                        arguments: {
                            ID: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1}
                        }
                    },
                    {
                        opcode: 'hasId',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'ID [ID] 이(가) 보이는가?',
                        arguments: {
                            ID: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1}
                        }
                    },
                    {
                        opcode: 'hasAny',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: '무언가 인식되었는가?'
                    },
                    {
                        opcode: 'count',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '인식된 개수'
                    },
                    {
                        opcode: 'firstId',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '인식된 ID'
                    },
                    '---',
                    {
                        opcode: 'stagePos',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'ID [ID] 의 무대 [AXIS] 좌표',
                        arguments: {
                            ID: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1},
                            AXIS: {type: Scratch.ArgumentType.STRING, menu: 'axis', defaultValue: 'x'}
                        }
                    },
                    {
                        opcode: 'property',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'ID [ID] 의 카메라 [PROP]',
                        arguments: {
                            ID: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1},
                            PROP: {type: Scratch.ArgumentType.STRING, menu: 'props', defaultValue: 'x'}
                        }
                    },
                    {
                        opcode: 'learnedCount',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '학습된 ID 개수'
                    },
                    '---',
                    {
                        opcode: 'learn',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '지금 보이는 것을 ID [ID] (으)로 학습하기',
                        arguments: {
                            ID: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1}
                        }
                    },
                    {
                        opcode: 'forget',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '학습한 내용 모두 잊기'
                    }
                ],
                menus: {
                    algorithms: {acceptReporters: false, items: ALGORITHMS},
                    axis: {acceptReporters: false, items: [{text: 'x', value: 'x'}, {text: 'y', value: 'y'}]},
                    props: {
                        acceptReporters: false,
                        items: [
                            {text: 'X좌표', value: 'x'},
                            {text: 'Y좌표', value: 'y'},
                            {text: '너비', value: 'w'},
                            {text: '높이', value: 'h'}
                        ]
                    }
                }
            };
        }

        // ---------------- 연결 ----------------
        isConnectedRaw () {
            return Boolean(this.serial && this.serial.connected);
        }

        isConnected () {
            return this.simulation || (this.isConnectedRaw() && this.lastResponseOk);
        }

        baudRate () {
            const sel = this.panel.el && this.panel.el.querySelector('.hl-baud');
            return sel ? Number(sel.value) : 115200;
        }

        setMessage (msg) {
            this.message = msg;
            this.panel.update();
        }

        connectButton () {
            this.connectWithPrompt();
        }

        simButton () {
            this.setSimulation(!this.simulation);
        }

        async connectWithPrompt () {
            if (!HuskyLensSerial.supported()) {
                this.setMessage('이 브라우저는 USB 연결을 지원하지 않아요. 크롬·엣지·웨일에서 열어 주세요.');
                return;
            }
            if (this.simulation) this.setSimulation(false);
            if (this.connecting) return;
            let port = null;
            try {
                const ports = await navigator.serial.getPorts();
                if (ports.length === 1) port = ports[0];
            } catch (e) { /* ignore */ }
            try {
                if (!port) port = await navigator.serial.requestPort();
            } catch (e) {
                this.setMessage('연결을 취소했거나 포트를 고르지 않았어요.');
                return;
            }
            await this.connectPort(port);
        }

        async connectPort (port) {
            if (this.isConnectedRaw() || this.connecting) return;
            this.connecting = true;
            try {
                // 포트를 열면 허스키렌즈가 재부팅되므로, 한 번만 열고 켜질 때까지 기다린다
                const baud = this.baudRate();
                const serial = new HuskyLensSerial(f => this.handleFrame(f), status => {
                    if (status === 'disconnected' && this.serial === serial) {
                        this.serial = null;
                        this.objects = [];
                        this.lastResponseOk = false;
                        this.setMessage('연결이 끊어졌어요. 케이블을 확인하고 다시 연결하세요.');
                    }
                });
                try {
                    await serial.open(port, baud);
                } catch (e) {
                    console.warn('[huskylens] open failed', e);
                    this.setMessage('포트를 열 수 없어요. 편집기 탭을 모두 닫고 케이블을 뺐다 꽂은 뒤 다시 열어 주세요.');
                    return;
                }
                this.serial = serial;
                this.lastResponseOk = false;
                try {
                    await port.setSignals({dataTerminalReady: false, requestToSend: false});
                } catch (e) {
                    console.warn('[huskylens] setSignals failed', e);
                }
                const started = Date.now();
                const LIMIT = 25000;
                const left = () => Math.max(0, Math.ceil((LIMIT - (Date.now() - started)) / 1000));
                // ① 재부팅이 끝날 때까지 기다리기: 최소 3초, 그리고 1.5초 동안 아무 신호도 없을 때까지
                while (Date.now() - started < LIMIT && this.serial === serial && serial.connected) {
                    const quiet = Date.now() - Math.max(serial.lastRxAt, started);
                    if (Date.now() - started > 3000 && quiet > 1500) break;
                    this.setMessage(`허스키렌즈가 켜지는 중이에요. 화면이 다시 켜질 때까지 기다려 주세요… (${left()}초)`);
                    await sleep(300);
                }
                // ② 말 걸기
                let ok = false;
                while (!ok && Date.now() - started < LIMIT && this.serial === serial && serial.connected) {
                    this.setMessage(`허스키렌즈에게 말을 거는 중이에요… (${left()}초)`);
                    ok = await this.knock();
                    if (!ok) await sleep(700);
                }
                console.info(`[huskylens] baud ${baud}: ${ok ? 'OK' : 'no answer'} after ${Date.now() - started}ms, received ${serial.rxBytes} bytes`);
                if (ok) {
                    this.lastResponseOk = true;
                    this.diagText = '';
                    this.message = '';
                    this.panel.update();
                    await this.sendAndWaitOk(CMD.REQUEST_ALGORITHM, int16(Number(this.algorithm)));
                    this.pollLoop(serial);
                    return;
                }
                const rx = serial.rxBytes;
                const sample = serial.rxSample.slice();
                this.serial = null;
                await serial.close();
                this.lastDiag = sample;
                const text = sample.map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : (b === 10 ? '\n' : '·'))).join('');
                const hex = sample.slice(0, 48).map(b => b.toString(16).padStart(2, '0')).join(' ');
                console.info('[huskylens] received sample text:', text);
                console.info('[huskylens] received sample hex:', hex);
                this.diagText = rx > 0 ? `받은 신호 ${rx}바이트\n${text.slice(0, 240)}\n[hex] ${hex}` : '받은 신호 없음 (0바이트)';
                this.setMessage(rx > 0 ?
                    '허스키렌즈가 알아들을 수 없는 신호를 보내요. 아래 진단 정보를 캡처해서 선생님께 보여 주세요.' :
                    '허스키렌즈가 대답하지 않아요. 기기 설정의 Protocol Type과 아래 속도가 같은지 확인하고 다시 연결해 주세요.');
            } finally {
                this.connecting = false;
            }
        }

        async disconnect () {
            if (this.serial) await this.serial.close();
            this.serial = null;
            this.objects = [];
            this.lastResponseOk = false;
            this.setMessage('연결을 끊었어요.');
        }

        setSimulation (on) {
            if (on && this.isConnectedRaw()) return;
            this.simulation = on;
            if (on && !Object.values(this.sim).some(s => s.visible)) this.sim[1].visible = true;
            if (!on) this.objects = [];
            this.refreshSimulation();
        }

        refreshSimulation () {
            if (this.simulation) {
                this.objects = [];
                for (let i = 0; i <= 5; i++) {
                    const s = this.sim[i];
                    if (s.visible) this.objects.push({id: i, x: s.x, y: s.y, w: s.w, h: s.h, kind: 'block'});
                }
                this.learnedTotal = 5;
                this.notifyUpdate();
            }
            this.panel.update();
        }

        // ---------------- 통신 ----------------
        enqueue (task) {
            const run = this.queue.then(task, task);
            this.queue = run.catch(() => {});
            return run;
        }

        handleFrame (frame) {
            this.lastResponseOk = true;
            if (this.pending) this.pending(frame);
        }

        /** 명령을 보내고 응답 프레임을 모은다. collect(frame) 가 true를 반환하면 완료 */
        transact (cmd, data, collect, timeout = 400) {
            return this.enqueue(() => new Promise(resolve => {
                if (!this.isConnectedRaw()) {
                    resolve(false);
                    return;
                }
                let finished = false;
                const done = result => {
                    if (finished) return;
                    finished = true;
                    this.pending = null;
                    clearTimeout(timer);
                    resolve(result);
                };
                const timer = setTimeout(() => done(false), timeout);
                this.pending = frame => {
                    if (collect(frame)) done(true);
                };
                this.serial.write(buildFrame(cmd, data)).catch(() => done(false));
            }));
        }

        knock () {
            return this.transact(CMD.REQUEST_KNOCK, [], f => f.cmd === CMD.RETURN_OK, 800);
        }

        sendAndWaitOk (cmd, data) {
            return this.transact(cmd, data, f => f.cmd === CMD.RETURN_OK, 1500);
        }

        requestResults () {
            let expected = -1;
            let learned = 0;
            const got = [];
            return this.transact(CMD.REQUEST, [], f => {
                if (f.cmd === CMD.RETURN_INFO) {
                    expected = readInt16(f.data, 0);
                    learned = readInt16(f.data, 2);
                } else if (f.cmd === CMD.RETURN_BLOCK) {
                    got.push({
                        x: readInt16(f.data, 0),
                        y: readInt16(f.data, 2),
                        w: readInt16(f.data, 4),
                        h: readInt16(f.data, 6),
                        id: readInt16(f.data, 8),
                        kind: 'block'
                    });
                } else if (f.cmd === CMD.RETURN_ARROW) {
                    const x1 = readInt16(f.data, 0);
                    const y1 = readInt16(f.data, 2);
                    const x2 = readInt16(f.data, 4);
                    const y2 = readInt16(f.data, 6);
                    got.push({x: x2, y: y2, w: x2 - x1, h: y2 - y1, id: readInt16(f.data, 8), kind: 'arrow'});
                }
                return expected >= 0 && got.length >= expected;
            }).then(ok => {
                if (ok) {
                    this.objects = got;
                    this.learnedTotal = learned;
                    this.notifyUpdate();
                }
                return ok;
            });
        }

        async pollLoop (serial) {
            let lastPanel = 0;
            while (this.serial === serial && serial.connected) {
                const ok = await this.requestResults();
                if (ok && !this.lastResponseOk) this.lastResponseOk = true;
                const now = Date.now();
                if (now - lastPanel > 200) {
                    this.panel.update();
                    lastPanel = now;
                }
                await sleep(ok ? 50 : 300);
            }
        }

        notifyUpdate () {
            const waiters = this.updateWaiters;
            this.updateWaiters = [];
            waiters.forEach(w => w());
        }

        waitForUpdate (timeout = 500) {
            return new Promise(resolve => {
                const t = setTimeout(resolve, timeout);
                this.updateWaiters.push(() => {
                    clearTimeout(t);
                    resolve();
                });
            });
        }

        // ---------------- 블록 구현 ----------------
        find (id) {
            id = Math.round(Scratch.Cast.toNumber(id));
            return this.objects.find(o => o.id === id) || null;
        }

        async setAlgorithm (args) {
            this.algorithm = String(args.ALGO);
            if (this.simulation) {
                this.panel.update();
                return;
            }
            if (!this.isConnectedRaw()) return;
            await this.sendAndWaitOk(CMD.REQUEST_ALGORITHM, int16(Number(this.algorithm)));
            this.objects = [];
            this.panel.update();
        }

        async refresh () {
            if (this.simulation) return;
            if (!this.isConnectedRaw()) return;
            await this.waitForUpdate();
        }

        whenAppears (args) {
            return Boolean(this.find(args.ID));
        }

        hasId (args) {
            return Boolean(this.find(args.ID));
        }

        hasAny () {
            return this.objects.length > 0;
        }

        count () {
            return this.objects.length;
        }

        firstId () {
            if (!this.objects.length) return 0;
            // 학습된 ID(1 이상)를 먼저, 같으면 화면 가운데에 가까운 것
            const sorted = this.objects.slice().sort((a, b) => {
                if ((a.id > 0) !== (b.id > 0)) return a.id > 0 ? -1 : 1;
                const da = ((a.x - (CAM_W / 2)) ** 2) + ((a.y - (CAM_H / 2)) ** 2);
                const db = ((b.x - (CAM_W / 2)) ** 2) + ((b.y - (CAM_H / 2)) ** 2);
                return da - db;
            });
            return sorted[0].id;
        }

        stagePos (args) {
            const o = this.find(args.ID);
            if (!o) return 0;
            if (args.AXIS === 'y') return Math.round(((CAM_H / 2) - o.y) * 1.5);
            return Math.round((o.x - (CAM_W / 2)) * 1.5);
        }

        property (args) {
            const o = this.find(args.ID);
            if (!o) return 0;
            return o[args.PROP] !== undefined ? o[args.PROP] : 0;
        }

        learnedCount () {
            return this.learnedTotal;
        }

        async learn (args) {
            const id = Math.max(1, Math.round(Scratch.Cast.toNumber(args.ID)));
            if (this.simulation) {
                if (this.sim[id]) {
                    this.sim[id].visible = true;
                    this.refreshSimulation();
                }
                return;
            }
            if (!this.isConnectedRaw()) return;
            await this.sendAndWaitOk(CMD.REQUEST_LEARN, int16(id));
        }

        async forget () {
            if (this.simulation) {
                for (let i = 0; i <= 5; i++) this.sim[i].visible = false;
                this.refreshSimulation();
                return;
            }
            if (!this.isConnectedRaw()) return;
            await this.sendAndWaitOk(CMD.REQUEST_FORGET, []);
        }
    }

    // 테스트용 내보내기
    if (typeof globalThis !== 'undefined') {
        globalThis.__huskylensInternals = {buildFrame, FrameParser, readInt16};
    }

    Scratch.extensions.register(new HuskyLensExtension());
})(Scratch);
